using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.IO;
using System.Reflection;

[assembly: AssemblyTitle("OkkhorHook")]
[assembly: AssemblyProduct("Okkhor")]
[assembly: AssemblyCompany("Omar Faruque")]
[assembly: AssemblyVersion("9.1.0.0")]
[assembly: AssemblyFileVersion("9.1.0.0")]

namespace Okkhor {
  public static class Hook {
    static bool bangla = false;
    public const string Version = "9.1.0";
    static string buffer = "";
    static string prevRendered = "";
    static IntPtr hookId = IntPtr.Zero;
    static int lastF2Tick=-10000, lastF7Tick=-10000, lastF8Tick=-10000;
    static volatile bool hotkeysEnabled = true; // KEYS OFF when user set custom shortcuts (Electron owns them)
    static readonly object Gate=new object();
    static uint mainThreadId=0;
    static LowLevelKeyboardProc proc = HookCallback;

    delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public KEYBDINPUT ki; public uint pad1; public uint pad2; } // sizeof must be 40 on x64 or SendInput fails
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int ptX; public int ptY; }

    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);
    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    static extern bool UnhookWindowsHookEx(IntPtr hhk);
    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    static extern IntPtr GetModuleHandle(string lpModuleName);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", SetLastError=true)] static extern bool PostThreadMessage(uint idThread, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);
    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    const int WH_KEYBOARD_LL = 13;
    const int WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101, WM_SYSKEYDOWN = 0x0104, WM_SYSKEYUP = 0x0105;
    const uint LLKHF_INJECTED = 0x10;
    const uint KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_UNICODE = 0x0004;

    static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
    static void Emit(string s) { lock(Gate){ Console.WriteLine(s); Console.Out.Flush(); } }
    static void Reset() { buffer = ""; prevRendered = ""; }

    static void SetMode(bool bn) {
      bangla = bn; Reset();
      Emit(bangla ? "MODE bn" : "MODE en");
    }

    static readonly object LogGate = new object();
    public static void Log(string s) {
      try {
        lock (LogGate) {
          string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Okkhor");
          Directory.CreateDirectory(dir);
          string file = Path.Combine(dir, "hook.log");
          try {
            FileInfo fi = new FileInfo(file);
            if (fi.Exists && fi.Length > 1024 * 1024) {
              string old = file + ".1";
              if (File.Exists(old)) File.Delete(old);
              File.Move(file, old);
            }
          } catch {}
          File.AppendAllText(file, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + s + "\r\n");
        }
      } catch {}
    }
    static void SendKeys(INPUT[] inputs) {
      if (inputs.Length == 0) return;
      uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
      if (sent != (uint)inputs.Length) Log("SendInput sent " + sent + "/" + inputs.Length + " err=" + Marshal.GetLastWin32Error() + " cbSize=" + Marshal.SizeOf(typeof(INPUT)));
    }
    static INPUT KeyInput(ushort vk, ushort scan, uint flags) {
      INPUT i = new INPUT(); i.type = 1;
      i.ki.wVk = vk; i.ki.wScan = scan; i.ki.dwFlags = flags; i.ki.time = 0; i.ki.dwExtraInfo = IntPtr.Zero;
      return i;
    }
    // Diff render: only the changed suffix is deleted/retyped, counted in
    // UTF-16 CODE UNITS, with the common prefix taken code-unit by code-unit
    // (NO grapheme-boundary backoff). Omar screenshot v8.0.0 proved the
    // target (Electron/Chromium textarea, Messenger, browser) deletes ONE
    // CODE UNIT per Backspace, not one grapheme: Ban->Bang backed off to
    // p=0 and sent 2 grapheme Backspaces for "বান" (3 code units), leaving
    // ব behind -> "ববাংলাদেশে"; gor->gorb likewise left র -> "গররবিত".
    // Code-unit diff: Ban->Bang deletes only ন, inserts ং; gor->gorb is
    // append-only ্‌ব. Exact-sentence simulation (Shift+B included) and
    // 1589-word exhaustive key-by-key simulation pass in BOTH code-unit
    // and grapheme Backspace target models.
    public static void Diff(string prev, string bn, out int backspaces, out string insert) {
      int p = 0;
      while (p < prev.Length && p < bn.Length && prev[p] == bn[p]) p++;
      backspaces = prev.Length - p;
      insert = bn.Substring(p);
    }
    static void Render() {
      string bn = buffer.Length == 0 ? "" : Phonetic.Transliterate(buffer);
      int backspaces; string insert;
      Diff(prevRendered, bn, out backspaces, out insert);
      List<INPUT> list = new List<INPUT>();
      for (int k = 0; k < backspaces; k++) {
        list.Add(KeyInput(0x08, 0, 0));
        list.Add(KeyInput(0x08, 0, KEYEVENTF_KEYUP));
      }
      foreach (char c in insert) {
        list.Add(KeyInput(0, (ushort)c, KEYEVENTF_UNICODE));
        list.Add(KeyInput(0, (ushort)c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
      }
      SendKeys(list.ToArray());
      prevRendered = bn;
    }
    static bool IsBoundary(string s, int idx) {
      if (idx <= 0 || idx >= s.Length) return true;
      // Not a boundary if the next char is a combining mark / virama / ZWNJ,
      // or the previous char is a virama/ZWJ joining into the next cluster.
      UnicodeCategory cat = CharUnicodeInfo.GetUnicodeCategory(s, idx);
      if (cat == UnicodeCategory.NonSpacingMark || cat == UnicodeCategory.SpacingCombiningMark
          || cat == UnicodeCategory.EnclosingMark) return false;
      char prev = s[idx - 1], next = s[idx];
      if (prev == '\u09cd' || prev == '\u200d' || next == '\u200c' || next == '\u200d') return false;
      return true;
    }
    static void SendText(string text) {
      List<INPUT> list = new List<INPUT>();
      foreach (char c in text) {
        list.Add(KeyInput(0, (ushort)c, KEYEVENTF_UNICODE));
        list.Add(KeyInput(0, (ushort)c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
      }
      SendKeys(list.ToArray());
    }

    // Map a virtual key to the character it types, or '\0'.
    static char MapChar(uint vk, bool shift, bool caps) {
      if (vk >= 0x41 && vk <= 0x5A) {
        char c = (char)('a' + (vk - 0x41));
        return (shift ^ caps) ? char.ToUpper(c) : c;
      }
      if (vk >= 0x30 && vk <= 0x39) {
        if (!shift) return (char)('0' + (vk - 0x30));
        return ")!@#$%^&*("[(int)(vk - 0x30)];
      }
      if (vk >= 0x60 && vk <= 0x69) return (char)('0' + (vk - 0x60)); // numpad
      switch (vk) {
        case 0xC0: return shift ? '~' : '`';
        case 0xDE: return shift ? '"' : '\'';
        case 0xBA: return shift ? ':' : ';';
        case 0xBC: return shift ? '<' : ',';
        case 0xBE: return shift ? '>' : '.';
        case 0xBF: return shift ? '?' : '/';
        case 0xBD: return shift ? '_' : '-';
        case 0xBB: return shift ? '+' : '=';
        case 0xDB: return shift ? '{' : '[';
        case 0xDD: return shift ? '}' : ']';
        case 0xDC: return shift ? '|' : '\\';
        case 0x6E: return '.'; // numpad decimal
      }
      return '\0';
    }
    static bool IsWordChar(char c) {
      return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
          || c == '`' || c == '\'' || c == '~' || c == ':' || c == '^' || c == '$' || c == ',';
    }

    static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
      // A hook callback must NEVER throw: an exception here can kill the
      // helper or get the hook silently removed by Windows, after which
      // F2 appears dead. On any error, pass the key through untouched.
      try { return HookCallbackInner(nCode, wParam, lParam); }
      catch (Exception ex) {
        try { Log("HookCallback error: " + ex.Message); Reset(); } catch {}
        return CallNextHookEx(hookId, nCode, wParam, lParam);
      }
    }
    static IntPtr HookCallbackInner(int nCode, IntPtr wParam, IntPtr lParam) {
      if (nCode < 0) return CallNextHookEx(hookId, nCode, wParam, lParam);
      KBDLLHOOKSTRUCT kb = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
      if ((kb.flags & LLKHF_INJECTED) != 0) return CallNextHookEx(hookId, nCode, wParam, lParam);
      int msg = wParam.ToInt32();
      bool isDown = (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN);
      bool isUp = (msg == WM_KEYUP || msg == WM_SYSKEYUP);
      uint vk = kb.vkCode;

      if (hotkeysEnabled && vk == 0x71) { // F2: Bangla <-> English, everywhere, no overlay
        // Timestamp debounce, NOT a down-flag: if the F2 keyup is ever
        // missed (focus change, hook re-register), a stuck flag made every
        // later F2 press do nothing (Omar video, v7.2.0). 300ms window
        // still swallows auto-repeat while held.
        if (isDown && Environment.TickCount - lastF2Tick > 300) { lastF2Tick = Environment.TickCount; SetMode(!bangla); }
        return (IntPtr)1;
      }
      if (hotkeysEnabled && vk == 0x76) { // F7: PRIMARY voice key (v8.4.0, Omar could not get F8 to work)
        if (isDown && Environment.TickCount - lastF7Tick > 300) { lastF7Tick = Environment.TickCount; Emit("F7"); }
        return (IntPtr)1;
      }
      if (hotkeysEnabled && vk == 0x77) { // F8: BACKUP voice key, same action as F7
        if (isDown && Environment.TickCount - lastF8Tick > 300) { lastF8Tick = Environment.TickCount; Emit("F8"); }
        return (IntPtr)1;
      }
      // Modifier-only keys (Shift for capital O/T/D/N/S/I/U/R/Z, CapsLock,
      // Ctrl/Alt/Win alone) pass through WITHOUT ending the current word.
      // v7.1.0 fell through to Reset() on Shift, so "bhalO" rendered
      // "ভাল" then a fresh "ও" instead of "ভালো".
      if (vk == 0x10 || vk == 0xA0 || vk == 0xA1 || vk == 0x11 || vk == 0xA2 || vk == 0xA3
          || vk == 0x12 || vk == 0xA4 || vk == 0xA5 || vk == 0x5B || vk == 0x5C
          || vk == 0x14 || vk == 0x90 || vk == 0x91) {
        return CallNextHookEx(hookId, nCode, wParam, lParam);
      }
      if (!bangla || !isDown) return CallNextHookEx(hookId, nCode, wParam, lParam);

      // Shortcuts (Ctrl/Alt/Win combos) pass through untouched.
      if (Down(0x11) || Down(0x12) || Down(0x5B) || Down(0x5C)) {
        Reset();
        return CallNextHookEx(hookId, nCode, wParam, lParam);
      }
      bool shift = Down(0x10);
      bool caps = (GetAsyncKeyState(0x14) & 0x0001) != 0;
      char c = MapChar(vk, shift, caps);

      if (c != '\0' && IsWordChar(c)) {
        // Capitals Avro treats same as lowercase (B=b, so Bangladeshe =
        // bangladeshe) are normalized in the buffer itself; meaningful
        // capitals O/T/D/N/S/I/U/R/Z/Y/G stay exact-case.
        if ("ABCEFHKLMPQVWXJ".IndexOf(c) >= 0) c = char.ToLowerInvariant(c);
        // Runaway guard: a word buffer past 64 roman chars means a boundary
        // was missed (focus change etc.); commit it instead of diffing a
        // huge string on every keystroke.
        if (buffer.Length >= 64) Reset();
        buffer += c;
        Render();
        return (IntPtr)1;
      }
      if (vk == 0x08 && buffer.Length > 0) { // Backspace inside current word
        buffer = buffer.Substring(0, buffer.Length - 1);
        Render();
        if (buffer.Length == 0) Reset();
        return (IntPtr)1;
      }
      if (c == '.') { // danda
        Reset();
        SendText("\u0964");
        return (IntPtr)1;
      }
      // Space / Enter / Tab / punctuation / arrows / Esc: word is finished,
      // the key itself goes through normally.
      Reset();
      return CallNextHookEx(hookId, nCode, wParam, lParam);
    }

    static IntPtr InstallHook() {
      using (System.Diagnostics.Process p = System.Diagnostics.Process.GetCurrentProcess())
      using (System.Diagnostics.ProcessModule m = p.MainModule) {
        return SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(m.ModuleName), 0);
      }
    }
    public static void Run() { Log("hook starting v" + Version);
      Thread stdin = new Thread(delegate() {
        string line;
        while ((line = Console.ReadLine()) != null) {
          line = line.Trim().ToUpperInvariant();
          if (line == "TOGGLE") SetMode(!bangla);
          else if (line == "BN") SetMode(true);
          else if (line == "EN") SetMode(false);
          else if (line == "PING") Emit("PONG");
          else if (line == "DICT OFF") { Phonetic.Autocorrect = false; Log("autocorrect off"); }
          else if (line == "DICT ON") { Phonetic.Autocorrect = true; Log("autocorrect on"); }
          else if (line == "KEYS OFF") { hotkeysEnabled = false; Log("built-in hotkeys off (custom shortcuts)"); }
          else if (line == "KEYS ON") { hotkeysEnabled = true; Log("built-in hotkeys on (defaults)"); }
          else if (line == "VERSION") Emit("VERSION " + Version);
          else if (line == "QUIT") Environment.Exit(0);
        }
        Environment.Exit(0); // Electron closed the pipe: do not linger
      });
      stdin.IsBackground = true;
      stdin.Start();

      mainThreadId = GetCurrentThreadId();
      hookId = InstallHook();
      if (hookId == IntPtr.Zero) { Log("ERROR hook-failed err=" + Marshal.GetLastWin32Error()); Emit("ERROR hook-failed"); return; }
      Log("READY en v" + Version + " cbSize=" + Marshal.SizeOf(typeof(INPUT))); Emit("READY en " + Version);
      // v8: NO periodic re-hook. Re-registering moved this hook to the
      // front of the chain every 20s; with any stale duplicate hook alive
      // the two alternated, buffers desynced, and rendering garbled
      // (extra ব in ববাংলাদেশে). Electron watchdog PING/PONG covers death.
      MSG msg;
      while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
        if (msg.message == 0x8001) {
          IntPtr old = hookId;
          IntPtr fresh = InstallHook();
          if (fresh != IntPtr.Zero) { hookId = fresh; if (old != IntPtr.Zero) UnhookWindowsHookEx(old); }
        }
      }
      UnhookWindowsHookEx(hookId);
    }
  }

  public static class Program {
    static System.Threading.Mutex singleMutex;
    [STAThread]
    public static void Main() {
      bool created;
      singleMutex = new System.Threading.Mutex(true, "OkkhorHookSingleInstanceV8", out created);
      if (!created) { Hook.Log("duplicate hook instance exiting"); return; }
      try { Hook.Run(); }
      catch (Exception ex) { Hook.Log("FATAL " + ex); Console.WriteLine("ERROR " + ex.Message); Console.Out.Flush(); }
    }
  }

  // Avro Phonetic layout v9.0.0 \u2014 identical rules/dictionary to transliterate.js.
  public static class Phonetic {
    public static bool Autocorrect = true;
    static readonly Dictionary<string, string> Dict = new Dictionary<string, string> {
      {"omar","\u0993\u09ae\u09b0"},
      {"alida","\u0986\u09b2\u09c0\u09a6\u09be"},
      {"bangladesh","\u09ac\u09be\u0982\u09b2\u09be\u09a6\u09c7\u09b6"},
      {"bangladeshe","\u09ac\u09be\u0982\u09b2\u09be\u09a6\u09c7\u09b6\u09c7"},
      {"basosthan","\u09ac\u09be\u09b8\u09b8\u09cd\u09a5\u09be\u09a8"},
      {"basosthane","\u09ac\u09be\u09b8\u09b8\u09cd\u09a5\u09be\u09a8\u09c7"},
      {"gorbito","\u0997\u09b0\u09cd\u09ac\u09bf\u09a4"},
      {"gorbo","\u0997\u09b0\u09cd\u09ac"},
      {"faruk","\u09ab\u09be\u09b0\u09c1\u0995"},
      {"faruq","\u09ab\u09be\u09b0\u09c1\u0995"},
      {"dhaka","\u09a2\u09be\u0995\u09be"},
      {"school","\u09b8\u09cd\u0995\u09c1\u09b2"},
      {"bhalobasha","\u09ad\u09be\u09b2\u09cb\u09ac\u09be\u09b8\u09be"},
      {"bhalobashi","\u09ad\u09be\u09b2\u09cb\u09ac\u09be\u09b8\u09bf"},
      {"sundor","\u09b8\u09c1\u09a8\u09cd\u09a6\u09b0"},
      {"shundor","\u09b8\u09c1\u09a8\u09cd\u09a6\u09b0"},
      {"manush","\u09ae\u09be\u09a8\u09c1\u09b7"},
      {"chobi","\u099b\u09ac\u09bf"},
      {"ongko","\u0985\u0999\u09cd\u0995"},
      {"chandra","\u099a\u09a8\u09cd\u09a6\u09cd\u09b0"},
      {"surjo","\u09b8\u09c2\u09b0\u09cd\u09af"},
      {"surya","\u09b8\u09c2\u09b0\u09cd\u09af"},
      {"brishti","\u09ac\u09c3\u09b7\u09cd\u099f\u09bf"},
      {"ajke","\u0986\u099c\u0995\u09c7"},
      {"kalke","\u0995\u09be\u09b2\u0995\u09c7"},
      {"ekhon","\u098f\u0996\u09a8"},
      {"tokhon","\u09a4\u0996\u09a8"},
      {"kokhon","\u0995\u0996\u09a8"},
      {"jekhane","\u09af\u09c7\u0996\u09be\u09a8\u09c7"},
      {"sekhane","\u09b8\u09c7\u0996\u09be\u09a8\u09c7"},
      {"ekhane","\u098f\u0996\u09be\u09a8\u09c7"},
      {"kOthay","\u0995\u09cb\u09a5\u09be\u09af\u09bc"},
      {"keno","\u0995\u09c7\u09a8"},
      {"kibhabe","\u0995\u09c0\u09ad\u09be\u09ac\u09c7"},
      {"ki","\u0995\u09bf"},
      {"kI","\u0995\u09c0"},
      {"ami","\u0986\u09ae\u09bf"},
      {"tumi","\u09a4\u09c1\u09ae\u09bf"},
      {"apni","\u0986\u09aa\u09a8\u09bf"},
      {"se","\u09b8\u09c7"},
      {"tara","\u09a4\u09be\u09b0\u09be"},
      {"amra","\u0986\u09ae\u09b0\u09be"},
      {"tOmra","\u09a4\u09cb\u09ae\u09b0\u09be"},
      {"amar","\u0986\u09ae\u09be\u09b0"},
      {"tOmar","\u09a4\u09cb\u09ae\u09be\u09b0"},
      {"tOmake","\u09a4\u09cb\u09ae\u09be\u0995\u09c7"},
      {"amake","\u0986\u09ae\u09be\u0995\u09c7"},
      {"apnake","\u0986\u09aa\u09a8\u09be\u0995\u09c7"},
      {"take","\u09a4\u09be\u0995\u09c7"},
      {"taderke","\u09a4\u09be\u09a6\u09c7\u09b0\u0995\u09c7"},
      {"apnar","\u0986\u09aa\u09a8\u09be\u09b0"},
      {"tar","\u09a4\u09be\u09b0"},
      {"tader","\u09a4\u09be\u09a6\u09c7\u09b0"},
      {"amader","\u0986\u09ae\u09be\u09a6\u09c7\u09b0"},
      {"bhalO","\u09ad\u09be\u09b2\u09cb"},
      {"kharap","\u0996\u09be\u09b0\u09be\u09aa"},
      {"bORo","\u09ac\u09a1\u09bc"},
      {"chOTo","\u099b\u09cb\u099f"},
      {"notun","\u09a8\u09a4\u09c1\u09a8"},
      {"purano","\u09aa\u09c1\u09b0\u09a8\u09cb"},
      {"purono","\u09aa\u09c1\u09b0\u09a8\u09cb"},
      {"prothom","\u09aa\u09cd\u09b0\u09a5\u09ae"},
      {"dwitiyo","\u09a6\u09cd\u09ac\u09bf\u09a4\u09c0\u09af\u09bc"},
      {"tritiyo","\u09a4\u09c3\u09a4\u09c0\u09af\u09bc"},
      {"shesh","\u09b6\u09c7\u09b7"},
      {"shuru","\u09b6\u09c1\u09b0\u09c1"},
      {"kaj","\u0995\u09be\u099c"},
      {"kora","\u0995\u09b0\u09be"},
      {"kori","\u0995\u09b0\u09bf"},
      {"korO","\u0995\u09b0\u09cb"},
      {"koren","\u0995\u09b0\u09c7\u09a8"},
      {"kore","\u0995\u09b0\u09c7"},
      {"hobe","\u09b9\u09ac\u09c7"},
      {"holO","\u09b9\u09b2\u09cb"},
      {"ache","\u0986\u099b\u09c7"},
      {"achi","\u0986\u099b\u09bf"},
      {"achO","\u0986\u099b\u09cb"},
      {"achen","\u0986\u099b\u09c7\u09a8"},
      {"chilo","\u099b\u09bf\u09b2"},
      {"nai","\u09a8\u09be\u0987"},
      {"nei","\u09a8\u09c7\u0987"},
      {"na","\u09a8\u09be"},
      {"hya","\u09b9\u09cd\u09af\u09be\u0981"},
      {"thik","\u09a0\u09bf\u0995"},
      {"bhul","\u09ad\u09c1\u09b2"},
      {"dhonnobad","\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6"},
      {"kemon","\u0995\u09c7\u09ae\u09a8"},
      {"kamon","\u0995\u09c7\u09ae\u09a8"},
      {"bhalO achi","\u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf"},
      {"nam","\u09a8\u09be\u09ae"},
      {"bari","\u09ac\u09be\u09a1\u09bc\u09bf"},
      {"ghor","\u0998\u09b0"},
      {"dOkan","\u09a6\u09cb\u0995\u09be\u09a8"},
      {"bajar","\u09ac\u09be\u099c\u09be\u09b0"},
      {"rasta","\u09b0\u09be\u09b8\u09cd\u09a4\u09be"},
      {"shohor","\u09b6\u09b9\u09b0"},
      {"gram","\u0997\u09cd\u09b0\u09be\u09ae"},
      {"desh","\u09a6\u09c7\u09b6"},
      {"bhasha","\u09ad\u09be\u09b7\u09be"},
      {"kotha","\u0995\u09a5\u09be"},
      {"golpo","\u0997\u09b2\u09cd\u09aa"},
      {"boi","\u09ac\u0987"},
      {"kolom","\u0995\u09b2\u09ae"},
      {"kagoj","\u0995\u09be\u0997\u099c"},
      {"pani","\u09aa\u09be\u09a8\u09bf"},
      {"khabar","\u0996\u09be\u09ac\u09be\u09b0"},
      {"bhat","\u09ad\u09be\u09a4"},
      {"mach","\u09ae\u09be\u099b"},
      {"mangsho","\u09ae\u09be\u0982\u09b8"},
      {"dim","\u09a1\u09bf\u09ae"},
      {"dudh","\u09a6\u09c1\u09a7"},
      {"cha","\u099a\u09be"},
      {"coffee","\u0995\u09ab\u09bf"},
      {"sokal","\u09b8\u0995\u09be\u09b2"},
      {"dupur","\u09a6\u09c1\u09aa\u09c1\u09b0"},
      {"bikal","\u09ac\u09bf\u0995\u09be\u09b2"},
      {"sondha","\u09b8\u09a8\u09cd\u09a7\u09cd\u09af\u09be"},
      {"rat","\u09b0\u09be\u09a4"},
      {"din","\u09a6\u09bf\u09a8"},
      {"soptaho","\u09b8\u09aa\u09cd\u09a4\u09be\u09b9"},
      {"mash","\u09ae\u09be\u09b8"},
      {"bochor","\u09ac\u099b\u09b0"},
      {"aj","\u0986\u099c"},
      {"kal","\u0995\u09be\u09b2"},
      {"goto","\u0997\u09a4"},
      {"agami","\u0986\u0997\u09be\u09ae\u09c0"},
      {"baba","\u09ac\u09be\u09ac\u09be"},
      {"ma","\u09ae\u09be"},
      {"bhai","\u09ad\u09be\u0987"},
      {"bon","\u09ac\u09cb\u09a8"},
      {"chele","\u099b\u09c7\u09b2\u09c7"},
      {"meye","\u09ae\u09c7\u09af\u09bc\u09c7"},
      {"bondhu","\u09ac\u09a8\u09cd\u09a7\u09c1"},
      {"stri","\u09b8\u09cd\u09a4\u09cd\u09b0\u09c0"},
      {"bOU","\u09ac\u09cc"},
      {"shami","\u09b8\u09cd\u09ac\u09be\u09ae\u09c0"},
      {"sontan","\u09b8\u09a8\u09cd\u09a4\u09be\u09a8"},
      {"bachcha","\u09ac\u09be\u099a\u09cd\u099a\u09be"},
      {"manushjon","\u09ae\u09be\u09a8\u09c1\u09b7\u099c\u09a8"},
      {"lOk","\u09b2\u09cb\u0995"},
      {"taka","\u099f\u09be\u0995\u09be"},
      {"dam","\u09a6\u09be\u09ae"},
      {"kinbo","\u0995\u09bf\u09a8\u09ac\u09cb"},
      {"kinte","\u0995\u09bf\u09a8\u09a4\u09c7"},
      {"bikri","\u09ac\u09bf\u0995\u09cd\u09b0\u09bf"},
      {"computer","\u0995\u09ae\u09cd\u09aa\u09bf\u0989\u099f\u09be\u09b0"},
      {"mobile","\u09ae\u09cb\u09ac\u09be\u0987\u09b2"},
      {"phone","\u09ab\u09cb\u09a8"},
      {"internet","\u0987\u09a8\u09cd\u099f\u09be\u09b0\u09a8\u09c7\u099f"},
      {"video","\u09ad\u09bf\u09a1\u09bf\u0993"},
      {"chaya","\u099b\u09be\u09af\u09bc\u09be"},
      {"alo","\u0986\u09b2\u09cb"},
      {"ondhokar","\u0985\u09a8\u09cd\u09a7\u0995\u09be\u09b0"},
      {"akash","\u0986\u0995\u09be\u09b6"},
      {"mati","\u09ae\u09be\u099f\u09bf"},
      {"gach","\u0997\u09be\u099b"},
      {"ful","\u09ab\u09c1\u09b2"},
      {"pakhi","\u09aa\u09be\u0996\u09bf"},
      {"kukur","\u0995\u09c1\u0995\u09c1\u09b0"},
      {"biral","\u09ac\u09bf\u09a1\u09bc\u09be\u09b2"},
      {"gorom","\u0997\u09b0\u09ae"},
      {"thanda","\u09a0\u09be\u09a8\u09cd\u09a1\u09be"},
      {"brishtir","\u09ac\u09c3\u09b7\u09cd\u099f\u09bf\u09b0"},
      {"hawa","\u09b9\u09be\u0993\u09af\u09bc\u09be"},
      {"batash","\u09ac\u09be\u09a4\u09be\u09b8"},
      {"agun","\u0986\u0997\u09c1\u09a8"},
      {"shanti","\u09b6\u09be\u09a8\u09cd\u09a4\u09bf"},
      {"juddho","\u09af\u09c1\u09a6\u09cd\u09a7"},
      {"joy","\u099c\u09af\u09bc"},
      {"porajoy","\u09aa\u09b0\u09be\u099c\u09af\u09bc"},
      {"shokti","\u09b6\u0995\u09cd\u09a4\u09bf"},
      {"durbol","\u09a6\u09c1\u09b0\u09cd\u09ac\u09b2"},
      {"sahosh","\u09b8\u09be\u09b9\u09b8"},
      {"bhoy","\u09ad\u09af\u09bc"},
      {"rag","\u09b0\u09be\u0997"},
      {"khushi","\u0996\u09c1\u09b6\u09bf"},
      {"dukkho","\u09a6\u09c1\u0983\u0996"},
      {"anondo","\u0986\u09a8\u09a8\u09cd\u09a6"},
      {"kanna","\u0995\u09be\u09a8\u09cd\u09a8\u09be"},
      {"hashi","\u09b9\u09be\u09b8\u09bf"},
      {"ghum","\u0998\u09c1\u09ae"},
      {"shopno","\u09b8\u09cd\u09ac\u09aa\u09cd\u09a8"},
      {"chinta","\u099a\u09bf\u09a8\u09cd\u09a4\u09be"},
      {"buddhi","\u09ac\u09c1\u09a6\u09cd\u09a7\u09bf"},
      {"gyan","\u099c\u09cd\u099e\u09be\u09a8"},
      {"shikkha","\u09b6\u09bf\u0995\u09cd\u09b7\u09be"},
      {"porashona","\u09aa\u09a1\u09bc\u09be\u09b6\u09cb\u09a8\u09be"},
      {"pora","\u09aa\u09a1\u09bc\u09be"},
      {"lekha","\u09b2\u09c7\u0996\u09be"},
      {"likhi","\u09b2\u09bf\u0996\u09bf"},
      {"pori","\u09aa\u09a1\u09bc\u09bf"},
      {"jani","\u099c\u09be\u09a8\u09bf"},
      {"janO","\u099c\u09be\u09a8\u09cb"},
      {"janen","\u099c\u09be\u09a8\u09c7\u09a8"},
      {"bujhi","\u09ac\u09c1\u099d\u09bf"},
      {"bujhlam","\u09ac\u09c1\u099d\u09b2\u09be\u09ae"},
      {"chai","\u099a\u09be\u0987"},
      {"chaO","\u099a\u09be\u0993"},
      {"chan","\u099a\u09be\u09a8"},
      {"lagbe","\u09b2\u09be\u0997\u09ac\u09c7"},
      {"laglO","\u09b2\u09be\u0997\u09b2\u09cb"},
      {"parbo","\u09aa\u09be\u09b0\u09ac\u09cb"},
      {"pari","\u09aa\u09be\u09b0\u09bf"},
      {"paren","\u09aa\u09be\u09b0\u09c7\u09a8"},
      {"jabo","\u09af\u09be\u09ac\u09cb"},
      {"jai","\u09af\u09be\u0987"},
      {"ashbo","\u0986\u09b8\u09ac\u09cb"},
      {"ashi","\u0986\u09b6\u09bf"},
      {"ashO","\u0986\u09b8\u09cb"},
      {"ashen","\u0986\u09b8\u09c7\u09a8"},
      {"thaki","\u09a5\u09be\u0995\u09bf"},
      {"thakO","\u09a5\u09be\u0995\u09cb"},
      {"thaken","\u09a5\u09be\u0995\u09c7\u09a8"},
      {"dekhi","\u09a6\u09c7\u0996\u09bf"},
      {"dekhO","\u09a6\u09c7\u0996\u09cb"},
      {"dekhen","\u09a6\u09c7\u0996\u09c7\u09a8"},
      {"shuni","\u09b6\u09c1\u09a8\u09bf"},
      {"shonO","\u09b6\u09cb\u09a8\u09cb"},
      {"shonen","\u09b6\u09cb\u09a8\u09c7\u09a8"},
      {"boli","\u09ac\u09b2\u09bf"},
      {"bolO","\u09ac\u09b2\u09cb"},
      {"bolen","\u09ac\u09b2\u09c7\u09a8"},
      {"khai","\u0996\u09be\u0987"},
      {"khaO","\u0996\u09be\u0993"},
      {"khan","\u0996\u09be\u09a8"},
      {"ghumai","\u0998\u09c1\u09ae\u09be\u0987"},
      {"achha","\u0986\u099a\u09cd\u099b\u09be"},
      {"othocho","\u0985\u09a5\u099a"},
      {"kintu","\u0995\u09bf\u09a8\u09cd\u09a4\u09c1"},
      {"ebong","\u098f\u09ac\u0982"},
      {"othoba","\u0985\u09a5\u09ac\u09be"},
      {"karon","\u0995\u09be\u09b0\u09a3"},
      {"tai","\u09a4\u09be\u0987"},
      {"jodi","\u09af\u09a6\u09bf"},
      {"tobe","\u09a4\u09ac\u09c7"},
      {"joto","\u09af\u09a4"},
      {"toto","\u09a4\u09a4"},
      {"shob","\u09b8\u09ac"},
      {"shobai","\u09b8\u09ac\u09be\u0987"},
      {"keu","\u0995\u09c7\u0989"},
      {"kichu","\u0995\u09bf\u099b\u09c1"},
      {"onek","\u0985\u09a8\u09c7\u0995"},
      {"olpo","\u0985\u09b2\u09cd\u09aa"},
      {"beshi","\u09ac\u09c7\u09b6\u09bf"},
      {"kom","\u0995\u09ae"},
      {"khub","\u0996\u09c1\u09ac"},
      {"ektu","\u098f\u0995\u099f\u09c1"},
      {"puro","\u09aa\u09c1\u09b0\u09cb"},
      {"purota","\u09aa\u09c1\u09b0\u09cb\u099f\u09be"},
      {"protidin","\u09aa\u09cd\u09b0\u09a4\u09bf\u09a6\u09bf\u09a8"},
      {"protita","\u09aa\u09cd\u09b0\u09a4\u09bf\u099f\u09be"},
      {"prottek","\u09aa\u09cd\u09b0\u09a4\u09cd\u09af\u09c7\u0995"},
      {"niyomito","\u09a8\u09bf\u09af\u09bc\u09ae\u09bf\u09a4"},
      {"somoy","\u09b8\u09ae\u09af\u09bc"},
      {"shomoy","\u09b8\u09ae\u09af\u09bc"},
      {"muhurto","\u09ae\u09c1\u09b9\u09c2\u09b0\u09cd\u09a4"},
      {"ghonta","\u0998\u09a3\u09cd\u099f\u09be"},
      {"minute","\u09ae\u09bf\u09a8\u09bf\u099f"},
      {"second","\u09b8\u09c7\u0995\u09c7\u09a8\u09cd\u09a1"},
      {"taratari","\u09a4\u09be\u09a1\u09bc\u09be\u09a4\u09be\u09a1\u09bc\u09bf"},
      {"aste","\u0986\u09b8\u09cd\u09a4\u09c7"},
      {"dhire","\u09a7\u09c0\u09b0\u09c7"},
      {"shohoj","\u09b8\u09b9\u099c"},
      {"kothin","\u0995\u09a0\u09bf\u09a8"},
      {"jotil","\u099c\u099f\u09bf\u09b2"},
      {"porishkar","\u09aa\u09b0\u09bf\u09b7\u09cd\u0995\u09be\u09b0"},
      {"sundori","\u09b8\u09c1\u09a8\u09cd\u09a6\u09b0\u09c0"},
      {"nayika","\u09a8\u09be\u09af\u09bc\u09bf\u0995\u09be"},
      {"nayok","\u09a8\u09be\u09af\u09bc\u0995"},
      {"cinema","\u09b8\u09bf\u09a8\u09c7\u09ae\u09be"},
      {"gan","\u0997\u09be\u09a8"},
      {"kobita","\u0995\u09ac\u09bf\u09a4\u09be"},
      {"uponyas","\u0989\u09aa\u09a8\u09cd\u09af\u09be\u09b8"},
      {"natok","\u09a8\u09be\u099f\u0995"},
      {"khela","\u0996\u09c7\u09b2\u09be"},
      {"football","\u09ab\u09c1\u099f\u09ac\u09b2"},
      {"cricket","\u0995\u09cd\u09b0\u09bf\u0995\u09c7\u099f"},
      {"joybangla","\u099c\u09af\u09bc \u09ac\u09be\u0982\u09b2\u09be"},
      {"swadhinota","\u09b8\u09cd\u09ac\u09be\u09a7\u09c0\u09a8\u09a4\u09be"},
      {"mukti","\u09ae\u09c1\u0995\u09cd\u09a4\u09bf"},
      {"biplob","\u09ac\u09bf\u09aa\u09cd\u09b2\u09ac"},
      {"andolon","\u0986\u09a8\u09cd\u09a6\u09cb\u09b2\u09a8"},
      {"sarkar","\u09b8\u09b0\u0995\u09be\u09b0"},
      {"montri","\u09ae\u09a8\u09cd\u09a4\u09cd\u09b0\u09c0"},
      {"nirbachon","\u09a8\u09bf\u09b0\u09cd\u09ac\u09be\u099a\u09a8"},
      {"vote","\u09ad\u09cb\u099f"},
      {"ain","\u0986\u0987\u09a8"},
      {"adalot","\u0986\u09a6\u09be\u09b2\u09a4"},
      {"police","\u09aa\u09c1\u09b2\u09bf\u09b6"},
      {"hospital","\u09b9\u09be\u09b8\u09aa\u09be\u09a4\u09be\u09b2"},
      {"doctor","\u09a1\u09be\u0995\u09cd\u09a4\u09be\u09b0"},
      {"oshudh","\u0993\u09b7\u09c1\u09a7"},
      {"rOg","\u09b0\u09cb\u0997"},
      {"sustho","\u09b8\u09c1\u09b8\u09cd\u09a5"},
      {"osustho","\u0985\u09b8\u09c1\u09b8\u09cd\u09a5"},
      {"byatha","\u09ac\u09cd\u09af\u09a5\u09be"},
      {"betha","\u09ac\u09cd\u09af\u09a5\u09be"},
      {"matha","\u09ae\u09be\u09a5\u09be"},
      {"chokh","\u099a\u09cb\u0996"},
      {"kan","\u0995\u09be\u09a8"},
      {"nak","\u09a8\u09be\u0995"},
      {"mukh","\u09ae\u09c1\u0996"},
      {"hat","\u09b9\u09be\u09a4"},
      {"pa","\u09aa\u09be"},
      {"buk","\u09ac\u09c1\u0995"},
      {"pet","\u09aa\u09c7\u099f"},
      {"shorir","\u09b6\u09b0\u09c0\u09b0"},
      {"rokto","\u09b0\u0995\u09cd\u09a4"},
      {"hridoy","\u09b9\u09c3\u09a6\u09af\u09bc"},
      {"mon","\u09ae\u09a8"},
      {"pran","\u09aa\u09cd\u09b0\u09be\u09a3"},
      {"jibon","\u099c\u09c0\u09ac\u09a8"},
      {"mrittu","\u09ae\u09c3\u09a4\u09cd\u09af\u09c1"},
      {"jonmo","\u099c\u09a8\u09cd\u09ae"},
      {"biye","\u09ac\u09bf\u09af\u09bc\u09c7"},
      {"songsar","\u09b8\u0982\u09b8\u09be\u09b0"},
      {"poribar","\u09aa\u09b0\u09bf\u09ac\u09be\u09b0"},
      {"atmiyo","\u0986\u09a4\u09cd\u09ae\u09c0\u09af\u09bc"},
      {"protibeshi","\u09aa\u09cd\u09b0\u09a4\u09bf\u09ac\u09c7\u09b6\u09c0"},
      {"otithi","\u0985\u09a4\u09bf\u09a5\u09bf"},
      {"mehman","\u09ae\u09c7\u09b9\u09ae\u09be\u09a8"},
      {"ekta","\u098f\u0995\u099f\u09be"},
      {"Omor","\u0993\u09ae\u09b0"},
      {"omor","\u0985\u09ae\u09b0"},
      {"bigggan","\u09ac\u09bf\u099c\u09cd\u099e\u09be\u09a8"},
      {"bidyaloy","\u09ac\u09bf\u09a6\u09cd\u09af\u09be\u09b2\u09af\u09bc"},
      {"bishwo","\u09ac\u09bf\u09b6\u09cd\u09ac"},
      {"bishwas","\u09ac\u09bf\u09b6\u09cd\u09ac\u09be\u09b8"},
      {"korrmo","\u0995\u09b0\u09cd\u09ae"},
      {"dhorrmo","\u09a7\u09b0\u09cd\u09ae"},
      {"hoThat","\u09b9\u09a0\u09be\u09ce"},
      {"songe","\u09b8\u0999\u09cd\u0997\u09c7"},
      {"bangla","\u09ac\u09be\u0982\u09b2\u09be"},
      {"banglay","\u09ac\u09be\u0982\u09b2\u09be\u09af\u09bc"},
      {"sonar","\u09b8\u09cb\u09a8\u09be\u09b0"},
      {"gai","\u0997\u09be\u0987"},
      {"aami","\u0986\u09ae\u09bf"},
      {"rukmini","\u09b0\u09c1\u0995\u09cd\u09ae\u09bf\u09a3\u09c0"},
      {"software","\u09b8\u09ab\u099f\u0993\u09af\u09bc\u09cd\u09af\u09be\u09b0"},
      {"aZDmin","\u0985\u09cd\u09af\u09be\u09a1\u09ae\u09bf\u09a8"},
      {"admin","\u0985\u09cd\u09af\u09be\u09a1\u09ae\u09bf\u09a8"},
      {"sir","\u09b8\u09cd\u09af\u09be\u09b0"},
      {"Omar","\u0993\u09ae\u09b0"},
      {"Faruque","\u09ab\u09be\u09b0\u09c1\u0995"},
      {"faruque","\u09ab\u09be\u09b0\u09c1\u0995"},
      {"Alida","\u0986\u09b2\u09c0\u09a6\u09be"},
      {"chapainawabganj","\u099a\u09be\u0981\u09aa\u09be\u0987\u09a8\u09ac\u09be\u09ac\u0997\u099e\u09cd\u099c"},
      {"Chapainawabganj","\u099a\u09be\u0981\u09aa\u09be\u0987\u09a8\u09ac\u09be\u09ac\u0997\u099e\u09cd\u099c"},
      {"rajshahi","\u09b0\u09be\u099c\u09b6\u09be\u09b9\u09c0"},
      {"khulna","\u0996\u09c1\u09b2\u09a8\u09be"},
      {"barishal","\u09ac\u09b0\u09bf\u09b6\u09be\u09b2"},
      {"sylhet","\u09b8\u09bf\u09b2\u09c7\u099f"},
      {"rangpur","\u09b0\u0982\u09aa\u09c1\u09b0"},
      {"mymensingh","\u09ae\u09af\u09bc\u09ae\u09a8\u09b8\u09bf\u0982\u09b9"},
      {"cumilla","\u0995\u09c1\u09ae\u09bf\u09b2\u09cd\u09b2\u09be"},
      {"comilla","\u0995\u09c1\u09ae\u09bf\u09b2\u09cd\u09b2\u09be"},
      {"narayanganj","\u09a8\u09be\u09b0\u09be\u09af\u09bc\u09a3\u0997\u099e\u09cd\u099c"},
      {"gazipur","\u0997\u09be\u099c\u09c0\u09aa\u09c1\u09b0"},
      {"tangail","\u099f\u09be\u0999\u09cd\u0997\u09be\u0987\u09b2"},
      {"jashore","\u09af\u09b6\u09cb\u09b0"},
      {"jessore","\u09af\u09b6\u09cb\u09b0"},
      {"bogura","\u09ac\u0997\u09c1\u09a1\u09bc\u09be"},
      {"bogra","\u09ac\u0997\u09c1\u09a1\u09bc\u09be"},
      {"dinajpur","\u09a6\u09bf\u09a8\u09be\u099c\u09aa\u09c1\u09b0"},
      {"pabna","\u09aa\u09be\u09ac\u09a8\u09be"},
      {"kushtia","\u0995\u09c1\u09b7\u09cd\u099f\u09bf\u09af\u09bc\u09be"},
      {"faridpur","\u09ab\u09b0\u09bf\u09a6\u09aa\u09c1\u09b0"},
      {"noakhali","\u09a8\u09cb\u09af\u09bc\u09be\u0996\u09be\u09b2\u09c0"},
      {"feni","\u09ab\u09c7\u09a8\u09c0"},
      {"brahmanbaria","\u09ac\u09cd\u09b0\u09be\u09b9\u09cd\u09ae\u09a3\u09ac\u09be\u09a1\u09bc\u09bf\u09af\u09bc\u09be"},
      {"habiganj","\u09b9\u09ac\u09bf\u0997\u099e\u09cd\u099c"},
      {"maulvibazar","\u09ae\u09cc\u09b2\u09ad\u09c0\u09ac\u09be\u099c\u09be\u09b0"},
      {"sunamganj","\u09b8\u09c1\u09a8\u09be\u09ae\u0997\u099e\u09cd\u099c"},
      {"netrokona","\u09a8\u09c7\u09a4\u09cd\u09b0\u0995\u09cb\u09a8\u09be"},
      {"sherpur","\u09b6\u09c7\u09b0\u09aa\u09c1\u09b0"},
      {"jamalpur","\u099c\u09be\u09ae\u09be\u09b2\u09aa\u09c1\u09b0"},
      {"kishoreganj","\u0995\u09bf\u09b6\u09cb\u09b0\u0997\u099e\u09cd\u099c"},
      {"manikganj","\u09ae\u09be\u09a8\u09bf\u0995\u0997\u099e\u09cd\u099c"},
      {"munshiganj","\u09ae\u09c1\u09a8\u09cd\u09b8\u09c0\u0997\u099e\u09cd\u099c"},
      {"narsingdi","\u09a8\u09b0\u09b8\u09bf\u0982\u09a6\u09c0"},
      {"madaripur","\u09ae\u09be\u09a6\u09be\u09b0\u09c0\u09aa\u09c1\u09b0"},
      {"shariatpur","\u09b6\u09b0\u09c0\u09af\u09bc\u09a4\u09aa\u09c1\u09b0"},
      {"rajbari","\u09b0\u09be\u099c\u09ac\u09be\u09a1\u09bc\u09c0"},
      {"gopalganj","\u0997\u09cb\u09aa\u09be\u09b2\u0997\u099e\u09cd\u099c"},
      {"narail","\u09a8\u09a1\u09bc\u09be\u0987\u09b2"},
      {"magura","\u09ae\u09be\u0997\u09c1\u09b0\u09be"},
      {"jhenaidah","\u099d\u09bf\u09a8\u09be\u0987\u09a6\u09b9"},
      {"chuadanga","\u099a\u09c1\u09af\u09bc\u09be\u09a1\u09be\u0999\u09cd\u0997\u09be"},
      {"meherpur","\u09ae\u09c7\u09b9\u09c7\u09b0\u09aa\u09c1\u09b0"},
      {"satkhira","\u09b8\u09be\u09a4\u0995\u09cd\u09b7\u09c0\u09b0\u09be"},
      {"bagerhat","\u09ac\u09be\u0997\u09c7\u09b0\u09b9\u09be\u099f"},
      {"pirojpur","\u09aa\u09bf\u09b0\u09cb\u099c\u09aa\u09c1\u09b0"},
      {"jhalokathi","\u099d\u09be\u09b2\u0995\u09be\u09a0\u09bf"},
      {"patuakhali","\u09aa\u099f\u09c1\u09af\u09bc\u09be\u0996\u09be\u09b2\u09c0"},
      {"bhola","\u09ad\u09cb\u09b2\u09be"},
      {"barguna","\u09ac\u09b0\u0997\u09c1\u09a8\u09be"},
      {"gaibandha","\u0997\u09be\u0987\u09ac\u09be\u09a8\u09cd\u09a7\u09be"},
      {"kurigram","\u0995\u09c1\u09a1\u09bc\u09bf\u0997\u09cd\u09b0\u09be\u09ae"},
      {"lalmonirhat","\u09b2\u09be\u09b2\u09ae\u09a8\u09bf\u09b0\u09b9\u09be\u099f"},
      {"nilphamari","\u09a8\u09c0\u09b2\u09ab\u09be\u09ae\u09be\u09b0\u09c0"},
      {"panchagarh","\u09aa\u099e\u09cd\u099a\u0997\u09a1\u09bc"},
      {"thakurgaon","\u09a0\u09be\u0995\u09c1\u09b0\u0997\u09be\u0981\u0993"},
      {"joypurhat","\u099c\u09af\u09bc\u09aa\u09c1\u09b0\u09b9\u09be\u099f"},
      {"naogaon","\u09a8\u0993\u0997\u09be\u0981"},
      {"natore","\u09a8\u09be\u099f\u09cb\u09b0"},
      {"sirajganj","\u09b8\u09bf\u09b0\u09be\u099c\u0997\u099e\u09cd\u099c"},
      {"chattogram","\u099a\u099f\u09cd\u099f\u0997\u09cd\u09b0\u09be\u09ae"},
      {"chittagong","\u099a\u099f\u09cd\u099f\u0997\u09cd\u09b0\u09be\u09ae"},
      {"coxsbazar","\u0995\u0995\u09cd\u09b8\u09ac\u09be\u099c\u09be\u09b0"},
      {"teknaf","\u099f\u09c7\u0995\u09a8\u09be\u09ab"},
      {"saintmartin","\u09b8\u09c7\u09a8\u09cd\u099f\u09ae\u09be\u09b0\u09cd\u099f\u09bf\u09a8"},
      {"nachol","\u09a8\u09be\u099a\u09cb\u09b2"},
      {"kholshi","\u0996\u09cb\u09b2\u09b8\u09bf"},
      {"daudpur","\u09a6\u09be\u0989\u09a6\u09aa\u09c1\u09b0"},
      {"tikrampur","\u099f\u09bf\u0995\u09b0\u09be\u09ae\u09aa\u09c1\u09b0"},
      {"bhalo","\u09ad\u09be\u09b2\u09cb"},
      {"kalo","\u0995\u09be\u09b2\u09cb"},
      {"boro","\u09ac\u09a1\u09bc"},
      {"choto","\u099b\u09cb\u099f"},
      {"holo","\u09b9\u09b2\u09cb"},
      {"koro","\u0995\u09b0\u09cb"},
      {"bolo","\u09ac\u09b2\u09cb"},
      {"shono","\u09b6\u09cb\u09a8\u09cb"},
      {"dekho","\u09a6\u09c7\u0996\u09cb"},
      {"asho","\u0986\u09b8\u09cb"},
      {"thako","\u09a5\u09be\u0995\u09cb"},
      {"jano","\u099c\u09be\u09a8\u09cb"},
      {"khao","\u0996\u09be\u0993"},
      {"jao","\u09af\u09be\u0993"},
      {"dao","\u09a6\u09be\u0993"},
      {"nao","\u09a8\u09be\u0993"},
      {"pao","\u09aa\u09be\u0993"},
      {"chao","\u099a\u09be\u0993"},
      {"acho","\u0986\u099b\u09cb"},
      {"tomo","\u09a4\u09cb\u09ae\u09cb"},
      {"kono","\u0995\u09cb\u09a8\u09cb"},
      {"jono","\u099c\u09a8\u09cd\u09af"},
      {"jonno","\u099c\u09a8\u09cd\u09af"},
      {"jonne","\u099c\u09a8\u09cd\u09af\u09c7"},
      {"moto","\u09ae\u09a4\u09cb"},
      {"koto","\u0995\u09a4\u09cb"},
      {"jotoTuku","\u09af\u09a4\u099f\u09c1\u0995\u09c1"},
      {"eto","\u098f\u09a4\u09cb"},
      {"oto","\u0985\u09a4\u09cb"},
      {"shoto","\u09b6\u09a4"},
      {"hajar","\u09b9\u09be\u099c\u09be\u09b0"},
      {"lakho","\u09b2\u09be\u0996\u09cb"},
      {"koti","\u0995\u09cb\u099f\u09bf"},
      {"prothome","\u09aa\u09cd\u09b0\u09a5\u09ae\u09c7"},
      {"sheshe","\u09b6\u09c7\u09b7\u09c7"},
      {"majhe","\u09ae\u09be\u099d\u09c7"},
      {"pore","\u09aa\u09b0\u09c7"},
      {"age","\u0986\u0997\u09c7"},
      {"ekhoni","\u098f\u0996\u09a8\u09bf"},
      {"tokhoni","\u09a4\u0996\u09a8\u09bf"},
      {"kokhono","\u0995\u0996\u09a8\u09cb"},
      {"jachchhi","\u09af\u09be\u099a\u09cd\u099b\u09bf"},
      {"jachchho","\u09af\u09be\u099a\u09cd\u099b\u09cb"},
      {"jachchhe","\u09af\u09be\u099a\u09cd\u099b\u09c7"},
      {"jachchhen","\u09af\u09be\u099a\u09cd\u099b\u09c7\u09a8"},
      {"jacchhi","\u09af\u09be\u099a\u09cd\u099b\u09bf"},
      {"jacchho","\u09af\u09be\u099a\u09cd\u099b\u09cb"},
      {"jacchhe","\u09af\u09be\u099a\u09cd\u099b\u09c7"},
      {"jacchhen","\u09af\u09be\u099a\u09cd\u099b\u09c7\u09a8"},
      {"ashchhi","\u0986\u09b8\u099b\u09bf"},
      {"ashchho","\u0986\u09b8\u099b\u09cb"},
      {"ashchhe","\u0986\u09b8\u099b\u09c7"},
      {"ashchhen","\u0986\u09b8\u099b\u09c7\u09a8"},
      {"korchhi","\u0995\u09b0\u099b\u09bf"},
      {"korchho","\u0995\u09b0\u099b\u09cb"},
      {"korchhe","\u0995\u09b0\u099b\u09c7"},
      {"korchhen","\u0995\u09b0\u099b\u09c7\u09a8"},
      {"bolchhi","\u09ac\u09b2\u099b\u09bf"},
      {"bolchhe","\u09ac\u09b2\u099b\u09c7"},
      {"dekhchhi","\u09a6\u09c7\u0996\u099b\u09bf"},
      {"dekhchhe","\u09a6\u09c7\u0996\u099b\u09c7"},
      {"shunchhi","\u09b6\u09c1\u09a8\u099b\u09bf"},
      {"shunchhe","\u09b6\u09c1\u09a8\u099b\u09c7"},
      {"khachchhi","\u0996\u09be\u099a\u09cd\u099b\u09bf"},
      {"khachchhe","\u0996\u09be\u099a\u09cd\u099b\u09c7"},
      {"ghumachchhi","\u0998\u09c1\u09ae\u09be\u099a\u09cd\u099b\u09bf"},
      {"thakchhi","\u09a5\u09be\u0995\u099b\u09bf"},
      {"jachchO","\u09af\u09be\u099a\u09cd\u099b\u09cb"},
      {"ashchO","\u0986\u09b8\u099b\u09cb"},
      {"korchO","\u0995\u09b0\u099b\u09cb"},
      {"ichha","\u0987\u099a\u09cd\u099b\u09be"},
      {"ichchha","\u0987\u099a\u09cd\u099b\u09be"},
      {"bachha","\u09ac\u09be\u099a\u09cd\u099b\u09be"},
      {"krishi","\u0995\u09c3\u09b7\u09bf"},
      {"krishok","\u0995\u09c3\u09b7\u0995"},
      {"shikkhok","\u09b6\u09bf\u0995\u09cd\u09b7\u0995"},
      {"chhatro","\u099b\u09be\u09a4\u09cd\u09b0"},
      {"chhatri","\u099b\u09be\u09a4\u09cd\u09b0\u09c0"},
      {"bidyaloyE","\u09ac\u09bf\u09a6\u09cd\u09af\u09be\u09b2\u09af\u09bc\u09c7"},
      {"porikkha","\u09aa\u09b0\u09c0\u0995\u09cd\u09b7\u09be"},
      {"result","\u09b0\u09c7\u099c\u09be\u09b2\u09cd\u099f"},
      {"chakri","\u099a\u09be\u0995\u09b0\u09bf"},
      {"bebsha","\u09ac\u09cd\u09af\u09ac\u09b8\u09be"},
      {"byabsha","\u09ac\u09cd\u09af\u09ac\u09b8\u09be"},
      {"dokandar","\u09a6\u09cb\u0995\u09be\u09a8\u09a6\u09be\u09b0"},
      {"kretra","\u0995\u09cd\u09b0\u09c7\u09a4\u09be"},
      {"kreta","\u0995\u09cd\u09b0\u09c7\u09a4\u09be"},
      {"bikreta","\u09ac\u09bf\u0995\u09cd\u09b0\u09c7\u09a4\u09be"},
      {"grahok","\u0997\u09cd\u09b0\u09be\u09b9\u0995"},
      {"shari","\u09b6\u09be\u09a1\u09bc\u09bf"},
      {"sari","\u09b6\u09be\u09a1\u09bc\u09bf"},
      {"lungi","\u09b2\u09c1\u0999\u09cd\u0997\u09bf"},
      {"gamchha","\u0997\u09be\u09ae\u099b\u09be"},
      {"chador","\u099a\u09be\u09a6\u09b0"},
      {"kapor","\u0995\u09be\u09aa\u09a1\u09bc"},
      {"kapoR","\u0995\u09be\u09aa\u09a1\u09bc"},
      {"poshak","\u09aa\u09cb\u09b6\u09be\u0995"},
      {"jama","\u099c\u09be\u09ae\u09be"},
      {"panjabi","\u09aa\u09be\u099e\u09cd\u099c\u09be\u09ac\u09bf"},
      {"threepiece","\u09a5\u09cd\u09b0\u09bf-\u09aa\u09bf\u09b8"},
      {"bichana","\u09ac\u09bf\u099b\u09be\u09a8\u09be"},
      {"potaka","\u09aa\u09a4\u09be\u0995\u09be"},
      {"bazarE","\u09ac\u09be\u099c\u09be\u09b0\u09c7"},
      {"dokane","\u09a6\u09cb\u0995\u09be\u09a8\u09c7"},
      {"bariTe","\u09ac\u09be\u09a1\u09bc\u09bf\u09a4\u09c7"},
      {"ghore","\u0998\u09b0\u09c7"},
      {"rastay","\u09b0\u09be\u09b8\u09cd\u09a4\u09be\u09af\u09bc"},
      {"shohore","\u09b6\u09b9\u09b0\u09c7"},
      {"grame","\u0997\u09cd\u09b0\u09be\u09ae\u09c7"},
      {"deshe","\u09a6\u09c7\u09b6\u09c7"},
      {"bideshe","\u09ac\u09bf\u09a6\u09c7\u09b6\u09c7"},
      {"germany","\u099c\u09be\u09b0\u09cd\u09ae\u09be\u09a8\u09bf"},
      {"germani","\u099c\u09be\u09b0\u09cd\u09ae\u09be\u09a8\u09bf"},
      {"deutschland","\u09a1\u09af\u09bc\u09c7\u099a\u09b2\u09cd\u09af\u09be\u09a8\u09cd\u09a1"},
      {"ausbildung","\u0986\u0989\u09b8\u09ac\u09bf\u09b2\u09cd\u09a1\u09c1\u0982"},
      {"english","\u0987\u0982\u09b0\u09c7\u099c\u09bf"},
      {"ingreji","\u0987\u0982\u09b0\u09c7\u099c\u09bf"},
      {"hindi","\u09b9\u09bf\u09a8\u09cd\u09a6\u09bf"},
      {"urdu","\u0989\u09b0\u09cd\u09a6\u09c1"},
      {"arbi","\u0986\u09b0\u09ac\u09bf"},
      {"sokalE","\u09b8\u0995\u09be\u09b2\u09c7"},
      {"rate","\u09b0\u09be\u09a4\u09c7"},
      {"dine","\u09a6\u09bf\u09a8\u09c7"},
      {"bikale","\u09ac\u09bf\u0995\u09be\u09b2\u09c7"},
      {"dupure","\u09a6\u09c1\u09aa\u09c1\u09b0\u09c7"},
      {"shondhay","\u09b8\u09a8\u09cd\u09a7\u09cd\u09af\u09be\u09af\u09bc"},
      {"majhrate","\u09ae\u09be\u099d\u09b0\u09be\u09a4\u09c7"},
      {"bhore","\u09ad\u09cb\u09b0\u09c7"},
      {"shondha","\u09b8\u09a8\u09cd\u09a7\u09cd\u09af\u09be"},
      {"shoptaho","\u09b8\u09aa\u09cd\u09a4\u09be\u09b9"},
      {"bochhor","\u09ac\u099b\u09b0"},
      {"mashe","\u09ae\u09be\u09b8\u09c7"},
      {"dineDine","\u09a6\u09bf\u09a8\u09c7 \u09a6\u09bf\u09a8\u09c7"},
      {"saptahik","\u09b8\u09be\u09aa\u09cd\u09a4\u09be\u09b9\u09bf\u0995"},
      {"mashik","\u09ae\u09be\u09b8\u09bf\u0995"},
      {"barshik","\u09ac\u09be\u09b0\u09cd\u09b7\u09bf\u0995"},
      {"dainik","\u09a6\u09c8\u09a8\u09bf\u0995"},
      {"whatsapp","\u09b9\u09cb\u09af\u09bc\u09be\u099f\u09b8\u0985\u09cd\u09af\u09be\u09aa"},
      {"facebook","\u09ab\u09c7\u09b8\u09ac\u09c1\u0995"},
      {"youtube","\u0987\u0989\u099f\u09bf\u0989\u09ac"},
      {"messenger","\u09ae\u09c7\u09b8\u09c7\u099e\u09cd\u099c\u09be\u09b0"},
      {"google","\u0997\u09c1\u0997\u09b2"},
      {"windows","\u0989\u0987\u09a8\u09cd\u09a1\u09cb\u099c"},
      {"laptop","\u09b2\u09cd\u09af\u09be\u09aa\u099f\u09aa"},
      {"keyboard","\u0995\u09bf\u09ac\u09cb\u09b0\u09cd\u09a1"},
      {"mouse","\u09ae\u09be\u0989\u09b8"},
      {"monitor","\u09ae\u09a8\u09bf\u099f\u09b0"},
      {"printer","\u09aa\u09cd\u09b0\u09bf\u09a8\u09cd\u099f\u09be\u09b0"},
      {"router","\u09b0\u09be\u0989\u099f\u09be\u09b0"},
      {"wifi","\u0993\u09af\u09bc\u09be\u0987\u09ab\u09be\u0987"},
      {"charger","\u099a\u09be\u09b0\u09cd\u099c\u09be\u09b0"},
      {"battery","\u09ac\u09cd\u09af\u09be\u099f\u09be\u09b0\u09bf"},
      {"camera","\u0995\u09cd\u09af\u09be\u09ae\u09c7\u09b0\u09be"},
      {"softwareE","\u09b8\u09ab\u099f\u0993\u09af\u09bc\u09cd\u09af\u09be\u09b0\u09c7"},
      {"website","\u0993\u09af\u09bc\u09c7\u09ac\u09b8\u09be\u0987\u099f"},
      {"online","\u0985\u09a8\u09b2\u09be\u0987\u09a8"},
      {"offline","\u0985\u09ab\u09b2\u09be\u0987\u09a8"},
      {"download","\u09a1\u09be\u0989\u09a8\u09b2\u09cb\u09a1"},
      {"upload","\u0986\u09aa\u09b2\u09cb\u09a1"},
      {"password","\u09aa\u09be\u09b8\u0993\u09af\u09bc\u09be\u09b0\u09cd\u09a1"},
      {"account","\u0985\u09cd\u09af\u09be\u0995\u09be\u0989\u09a8\u09cd\u099f"},
      {"login","\u09b2\u0997\u0987\u09a8"},
      {"email","\u0987\u09ae\u09c7\u0987\u09b2"},
      {"message","\u09ae\u09c7\u09b8\u09c7\u099c"},
      {"notification","\u09a8\u09cb\u099f\u09bf\u09ab\u09bf\u0995\u09c7\u09b6\u09a8"},
      {"update","\u0986\u09aa\u09a1\u09c7\u099f"},
      {"setting","\u09b8\u09c7\u099f\u09bf\u0982"},
      {"settings","\u09b8\u09c7\u099f\u09bf\u0982\u09b8"},
      {"install","\u0987\u09a8\u09b8\u09cd\u099f\u09b2"},
      {"version","\u09ad\u09be\u09b0\u09cd\u09b8\u09a8"},
      {"banglaomar","\u09ac\u09be\u0982\u09b2\u09be\u0993\u09ae\u09b0"},
      {"okkhor","\u0985\u0995\u09cd\u09b7\u09b0"},
      {"Okkhor","\u09ac\u09be\u0982\u09b2\u09be\u0993\u09ae\u09b0"},
      {"assalamu","\u0986\u09b8\u09b8\u09be\u09b2\u09be\u09ae\u09c1"},
      {"alaikum","\u0986\u09b2\u09be\u0987\u0995\u09c1\u09ae"},
      {"inshaallah","\u0987\u09a8\u09b6\u09be\u0986\u09b2\u09cd\u09b2\u09be\u09b9"},
      {"alhamdulillah","\u0986\u09b2\u09b9\u09be\u09ae\u09a6\u09c1\u09b2\u09bf\u09b2\u09cd\u09b2\u09be\u09b9"},
      {"bismillah","\u09ac\u09bf\u09b8\u09ae\u09bf\u09b2\u09cd\u09b2\u09be\u09b9"},
      {"allah","\u0986\u09b2\u09cd\u09b2\u09be\u09b9"},
      {"mashaallah","\u09ae\u09be\u09b6\u09be\u0986\u09b2\u09cd\u09b2\u09be\u09b9"},
      {"shuvo","\u09b6\u09c1\u09ad"},
      {"shubho","\u09b6\u09c1\u09ad"},
      {"jonmodin","\u099c\u09a8\u09cd\u09ae\u09a6\u09bf\u09a8"},
      {"bibahobarshiki","\u09ac\u09bf\u09ac\u09be\u09b9\u09ac\u09be\u09b0\u09cd\u09b7\u09bf\u0995\u09c0"},
      {"eid","\u0988\u09a6"},
      {"ramadan","\u09b0\u09ae\u099c\u09be\u09a8"},
      {"roja","\u09b0\u09cb\u099c\u09be"},
      {"namaj","\u09a8\u09be\u09ae\u09be\u099c"},
      {"masjid","\u09ae\u09b8\u099c\u09bf\u09a6"},
      {"puja","\u09aa\u09c2\u099c\u09be"},
      {"mondir","\u09ae\u09a8\u09cd\u09a6\u09bf\u09b0"},
      {"girja","\u0997\u09bf\u09b0\u09cd\u099c\u09be"},
      {"babaMa","\u09ac\u09be\u09ac\u09be-\u09ae\u09be"},
      {"dada","\u09a6\u09be\u09a6\u09be"},
      {"dadi","\u09a6\u09be\u09a6\u09bf"},
      {"nana","\u09a8\u09be\u09a8\u09be"},
      {"nani","\u09a8\u09be\u09a8\u09bf"},
      {"chacha","\u099a\u09be\u099a\u09be"},
      {"chachi","\u099a\u09be\u099a\u09bf"},
      {"mama","\u09ae\u09be\u09ae\u09be"},
      {"mami","\u09ae\u09be\u09ae\u09bf"},
      {"khala","\u0996\u09be\u09b2\u09be"},
      {"fupu","\u09ab\u09c1\u09aa\u09c1"},
      {"shoshur","\u09b6\u09cd\u09ac\u09b6\u09c1\u09b0"},
      {"shashuri","\u09b6\u09be\u09b6\u09c1\u09a1\u09bc\u09bf"},
      {"bou","\u09ac\u09cc"},
      {"jamai","\u099c\u09be\u09ae\u09be\u0987"},
      {"putro","\u09aa\u09c1\u09a4\u09cd\u09b0"},
      {"konna","\u0995\u09a8\u09cd\u09af\u09be"},
      {"onekdin","\u0985\u09a8\u09c7\u0995\u09a6\u09bf\u09a8"},
      {"kichudin","\u0995\u09bf\u099b\u09c1\u09a6\u09bf\u09a8"},
      {"prottekdin","\u09aa\u09cd\u09b0\u09a4\u09cd\u09af\u09c7\u0995\u09a6\u09bf\u09a8"},
      {"majhemajhe","\u09ae\u09be\u099d\u09c7\u09ae\u09be\u099d\u09c7"},
      {"hothat","\u09b9\u09a0\u09be\u09ce"},
      {"hothatkore","\u09b9\u09a0\u09be\u09ce \u0995\u09b0\u09c7"},
      {"asteaste","\u0986\u09b8\u09cd\u09a4\u09c7 \u0986\u09b8\u09cd\u09a4\u09c7"},
      {"taratariKore","\u09a4\u09be\u09a1\u09bc\u09be\u09a4\u09be\u09a1\u09bc\u09bf \u0995\u09b0\u09c7"},
      {"bhalobhabe","\u09ad\u09be\u09b2\u09cb\u09ad\u09be\u09ac\u09c7"},
      {"thikbhabe","\u09a0\u09bf\u0995\u09ad\u09be\u09ac\u09c7"},
      {"shundorbhabe","\u09b8\u09c1\u09a8\u09cd\u09a6\u09b0\u09ad\u09be\u09ac\u09c7"},
      {"kibhabeO","\u0995\u09c0\u09ad\u09be\u09ac\u09c7\u0993"},
      {"jekono","\u09af\u09c7\u0995\u09cb\u09a8\u09cb"},
      {"sekono","\u09b8\u09c7\u0995\u09cb\u09a8\u09cb"},
      {"jokhoni","\u09af\u0996\u09a8\u0987"},
      {"tokhoniT","\u09a4\u0996\u09a8\u0987"},
      {"ebhabe","\u098f\u09ad\u09be\u09ac\u09c7"},
      {"obhabe","\u0993\u09ad\u09be\u09ac\u09c7"},
      {"sebhabe","\u09b8\u09c7\u09ad\u09be\u09ac\u09c7"},
      {"jebhabe","\u09af\u09c7\u09ad\u09be\u09ac\u09c7"},
      {"amaderke","\u0986\u09ae\u09be\u09a6\u09c7\u09b0\u0995\u09c7"},
      {"tomader","\u09a4\u09cb\u09ae\u09be\u09a6\u09c7\u09b0"},
      {"apnader","\u0986\u09aa\u09a8\u09be\u09a6\u09c7\u09b0"},
      {"oder","\u0993\u09a6\u09c7\u09b0"},
      {"eder","\u098f\u09a6\u09c7\u09b0"},
      {"amaderi","\u0986\u09ae\u09be\u09a6\u09c7\u09b0\u0987"},
      {"tomari","\u09a4\u09cb\u09ae\u09be\u09b0\u0987"},
      {"apnari","\u0986\u09aa\u09a8\u09be\u09b0\u0987"},
      {"amari","\u0986\u09ae\u09be\u09b0\u0987"},
      {"hobeNa","\u09b9\u09ac\u09c7 \u09a8\u09be"},
      {"hobena","\u09b9\u09ac\u09c7 \u09a8\u09be"},
      {"parbona","\u09aa\u09be\u09b0\u09ac\u09cb \u09a8\u09be"},
      {"janina","\u099c\u09be\u09a8\u09bf \u09a8\u09be"},
      {"janinaT","\u099c\u09be\u09a8\u09bf \u09a8\u09be"},
      {"bujhinai","\u09ac\u09c1\u099d\u09bf \u09a8\u09be\u0987"},
      {"dekhini","\u09a6\u09c7\u0996\u09bf\u09a8\u09bf"},
      {"shunini","\u09b6\u09c1\u09a8\u09bf\u09a8\u09bf"},
      {"bolini","\u09ac\u09b2\u09bf\u09a8\u09bf"},
      {"korini","\u0995\u09b0\u09bf\u09a8\u09bf"},
      {"jaini","\u09af\u09be\u0987\u09a8\u09bf"},
      {"ashini","\u0986\u09b8\u09bf\u09a8\u09bf"},
      {"khaini","\u0996\u09be\u0987\u09a8\u09bf"},
      {"lagbeNa","\u09b2\u09be\u0997\u09ac\u09c7 \u09a8\u09be"},
      {"chaile","\u099a\u09be\u0987\u09b2\u09c7"},
      {"parle","\u09aa\u09be\u09b0\u09b2\u09c7"},
      {"bolle","\u09ac\u09b2\u09b2\u09c7"},
      {"korle","\u0995\u09b0\u09b2\u09c7"},
      {"gele","\u0997\u09c7\u09b2\u09c7"},
      {"ele","\u098f\u09b2\u09c7"},
      {"ashle","\u0986\u09b8\u09b2\u09c7"},
      {"dekhle","\u09a6\u09c7\u0996\u09b2\u09c7"},
      {"shunle","\u09b6\u09c1\u09a8\u09b2\u09c7"},
      {"khele","\u0996\u09c7\u09b2\u09c7"},
      {"ghumale","\u0998\u09c1\u09ae\u09be\u09b2\u09c7"},
      {"thakle","\u09a5\u09be\u0995\u09b2\u09c7"},
      {"hoile","\u09b9\u0987\u09b2\u09c7"},
      {"hole","\u09b9\u09b2\u09c7"},
      {"thakbo","\u09a5\u09be\u0995\u09ac\u09cb"},
      {"bolbo","\u09ac\u09b2\u09ac\u09cb"},
      {"korbo","\u0995\u09b0\u09ac\u09cb"},
      {"dekhbo","\u09a6\u09c7\u0996\u09ac\u09cb"},
      {"shunbo","\u09b6\u09c1\u09a8\u09ac\u09cb"},
      {"khabo","\u0996\u09be\u09ac\u09cb"},
      {"ghumabo","\u0998\u09c1\u09ae\u09be\u09ac\u09cb"},
      {"likhbo","\u09b2\u09bf\u0996\u09ac\u09cb"},
      {"porbo","\u09aa\u09a1\u09bc\u09ac\u09cb"},
      {"kinboT","\u0995\u09bf\u09a8\u09ac\u09cb"},
      {"thakbe","\u09a5\u09be\u0995\u09ac\u09c7"},
      {"bolbe","\u09ac\u09b2\u09ac\u09c7"},
      {"korbe","\u0995\u09b0\u09ac\u09c7"},
      {"dekhbe","\u09a6\u09c7\u0996\u09ac\u09c7"},
      {"shunbe","\u09b6\u09c1\u09a8\u09ac\u09c7"},
      {"khabE","\u0996\u09be\u09ac\u09c7"},
      {"jabe","\u09af\u09be\u09ac\u09c7"},
      {"ashbe","\u0986\u09b8\u09ac\u09c7"},
      {"likhbe","\u09b2\u09bf\u0996\u09ac\u09c7"},
      {"porbe","\u09aa\u09a1\u09bc\u09ac\u09c7"},
      {"thakben","\u09a5\u09be\u0995\u09ac\u09c7\u09a8"},
      {"bolben","\u09ac\u09b2\u09ac\u09c7\u09a8"},
      {"korben","\u0995\u09b0\u09ac\u09c7\u09a8"},
      {"jaben","\u09af\u09be\u09ac\u09c7\u09a8"},
      {"ashben","\u0986\u09b8\u09ac\u09c7\u09a8"},
      {"angul","\u0986\u0999\u09c1\u09b2"},
      {"rangin","\u09b0\u0999\u09bf\u09a8"},
      {"sangit","\u09b8\u0982\u0997\u09c0\u09a4"},
      {"shongit","\u09b8\u0982\u0997\u09c0\u09a4"},
      {"bangali","\u09ac\u09be\u0999\u09be\u09b2\u09bf"},
      {"chhobi","\u099b\u09ac\u09bf"},
      {"chhele","\u099b\u09c7\u09b2\u09c7"},
      {"swachchho","\u09b8\u09cd\u09ac\u099a\u09cd\u099b"},
      {"uchchho","\u0989\u099a\u09cd\u099b"},
      {"dikkha","\u09a6\u09c0\u0995\u09cd\u09b7\u09be"},
      {"rakkha","\u09b0\u0995\u09cd\u09b7\u09be"},
      {"shakkhat","\u09b8\u09be\u0995\u09cd\u09b7\u09be\u09ce"},
      {"sakkhat","\u09b8\u09be\u0995\u09cd\u09b7\u09be\u09ce"},
      {"mokkho","\u09ae\u09cb\u0995\u09cd\u09b7"},
      {"sukho","\u09b8\u09c1\u0996"},
      {"dukho","\u09a6\u09c1\u0983\u0996"},
      {"bhanga","\u09ad\u09be\u0999\u09be"},
      {"ganga","\u0997\u0999\u09cd\u0997\u09be"},
      {"langol","\u09b2\u09be\u0999\u09b2"},
      {"mangol","\u09ae\u0999\u09cd\u0997\u09b2"},
      {"sangam","\u09b8\u0999\u09cd\u0997\u09ae"},
      {"sangbad","\u09b8\u0982\u09ac\u09be\u09a6"},
      {"sangjog","\u09b8\u0982\u09af\u09cb\u0997"},
      {"sangskriti","\u09b8\u0982\u09b8\u09cd\u0995\u09c3\u09a4\u09bf"},
      {"sangstha","\u09b8\u0982\u09b8\u09cd\u09a5\u09be"},
      {"sangathan","\u09b8\u0982\u0997\u09a0\u09a8"},
      {"ongsho","\u0985\u0982\u09b6"},
      {"ingrej","\u0987\u0982\u09b0\u09c7\u099c"},
      {"shongbad","\u09b8\u0982\u09ac\u09be\u09a6"},
      {"shongjog","\u09b8\u0982\u09af\u09cb\u0997"},
      {"shongskriti","\u09b8\u0982\u09b8\u09cd\u0995\u09c3\u09a4\u09bf"},
      {"shongstha","\u09b8\u0982\u09b8\u09cd\u09a5\u09be"},
      {"shongathan","\u09b8\u0982\u0997\u09a0\u09a8"},
      {"ranga","\u09b0\u09be\u0999\u09be"},
      {"anga","\u0985\u0999\u09cd\u0997"},
      {"sanga","\u09b8\u0999\u09cd\u0997"},
      {"bongo","\u09ac\u0999\u09cd\u0997"},
      {"rongo","\u09b0\u0999\u09cd\u0997"},
      {"shongo","\u09b8\u0999\u09cd\u0997"},
      {"longo","\u09b2\u0999\u09cd\u0997"},
      {"prochur","\u09aa\u09cd\u09b0\u099a\u09c1\u09b0"},
      {"prochar","\u09aa\u09cd\u09b0\u099a\u09be\u09b0"},
      {"procholito","\u09aa\u09cd\u09b0\u099a\u09b2\u09bf\u09a4"},
      {"prochondo","\u09aa\u09cd\u09b0\u099a\u09a3\u09cd\u09a1"},
      {"prochesta","\u09aa\u09cd\u09b0\u099a\u09c7\u09b7\u09cd\u099f\u09be"},
      {"ochol","\u0985\u099a\u09b2"},
      {"achol","\u0985\u099a\u09b2"},
      {"sochol","\u09b8\u099a\u09b2"},
      {"chanchal","\u099a\u099e\u09cd\u099a\u09b2"},
      {"chonchol","\u099a\u099e\u09cd\u099a\u09b2"},
      {"cholche","\u099a\u09b2\u099b\u09c7"},
      {"cholchi","\u099a\u09b2\u099b\u09bf"},
      {"cholbo","\u099a\u09b2\u09ac\u09cb"},
      {"cholbe","\u099a\u09b2\u09ac\u09c7"},
      {"cholle","\u099a\u09b2\u09b2\u09c7"},
      {"chollo","\u099a\u09b2\u09b2\u09cb"},
      {"cholo","\u099a\u09b2\u09cb"},
      {"chole","\u099a\u09b2\u09c7"},
      {"cholun","\u099a\u09b2\u09c1\u09a8"},
      {"chesta","\u099a\u09c7\u09b7\u09cd\u099f\u09be"},
      {"chirodin","\u099a\u09bf\u09b0\u09a6\u09bf\u09a8"},
      {"chithi","\u099a\u09bf\u09a0\u09bf"},
      {"chena","\u099a\u09c7\u09a8\u09be"},
      {"chene","\u099a\u09c7\u09a8\u09c7"},
      {"chini","\u099a\u09bf\u09a8\u09bf"},
      {"chul","\u099a\u09c1\u09b2"},
      {"chup","\u099a\u09c1\u09aa"},
      {"chap","\u099a\u09be\u09aa"},
      {"chapa","\u099a\u09be\u09aa\u09be"},
      {"choturtho","\u099a\u09a4\u09c1\u09b0\u09cd\u09a5"},
      {"pancham","\u09aa\u099e\u09cd\u099a\u09ae"},
      {"shostho","\u09b7\u09b7\u09cd\u09a0"},
      {"panch","\u09aa\u09be\u0981\u099a"},
      {"panchti","\u09aa\u09be\u0981\u099a\u099f\u09bf"},
      {"hochchhe","\u09b9\u099a\u09cd\u099b\u09c7"},
      {"hochchhi","\u09b9\u099a\u09cd\u099b\u09bf"},
      {"hochchho","\u09b9\u099a\u09cd\u099b\u09cb"},
      {"hochchhen","\u09b9\u099a\u09cd\u099b\u09c7\u09a8"},
      {"hocchhi","\u09b9\u099a\u09cd\u099b\u09bf"},
      {"hocchho","\u09b9\u099a\u09cd\u099b\u09cb"},
      {"porche","\u09aa\u09a1\u09bc\u099b\u09c7"},
      {"porchhi","\u09aa\u09a1\u09bc\u099b\u09bf"},
      {"porchi","\u09aa\u09a1\u09bc\u099b\u09bf"},
      {"porte","\u09aa\u09a1\u09bc\u09a4\u09c7"},
      {"porlam","\u09aa\u09a1\u09bc\u09b2\u09be\u09ae"},
      {"porlo","\u09aa\u09a1\u09bc\u09b2\u09cb"},
      {"tomar","\u09a4\u09cb\u09ae\u09be\u09b0"},
      {"dokan","\u09a6\u09cb\u0995\u09be\u09a8"},
      {"lok","\u09b2\u09cb\u0995"},
      {"barite","\u09ac\u09be\u09a1\u09bc\u09bf\u09a4\u09c7"},
      {"gelo","\u0997\u09c7\u09b2\u09cb"},
      {"elo","\u098f\u09b2\u09cb"},
      {"khamokha","\u0996\u09be\u09ae\u09cb\u0996\u09be"},
      {"khamokhai","\u0996\u09be\u09ae\u09cb\u0996\u09be\u0987"},
      {"shorbo","\u09b8\u09b0\u09cd\u09ac"},
      {"noy","\u09a8\u09af\u09bc"},
      {"egaro","\u098f\u0997\u09be\u09b0\u09cb"},
      {"baro","\u09ac\u09be\u09b0\u09cb"},
      {"tero","\u09a4\u09c7\u09b0\u09cb"},
      {"chouddo","\u099a\u09cc\u09a6\u09cd\u09a6"},
      {"ponero","\u09aa\u09a8\u09c7\u09b0\u09cb"},
      {"sholo","\u09b7\u09cb\u09b2\u09cb"},
      {"sotero","\u09b8\u09a4\u09c7\u09b0\u09cb"},
      {"atharo","\u0986\u09a0\u09be\u09b0\u09cb"},
      {"unish","\u098a\u09a8\u09bf\u09b6"},
      {"bish","\u09ac\u09bf\u09b6"},
      {"ekush","\u098f\u0995\u09c1\u09b6"},
      {"baish","\u09ac\u09be\u0987\u09b6"},
      {"teish","\u09a4\u09c7\u0987\u09b6"},
      {"chobbish","\u099a\u09ac\u09cd\u09ac\u09bf\u09b6"},
      {"panchish","\u09aa\u0981\u099a\u09bf\u09b6"},
      {"chhabbish","\u099b\u09be\u09ac\u09cd\u09ac\u09bf\u09b6"},
      {"shatash","\u09b8\u09be\u09a4\u09be\u09b6"},
      {"attash","\u0986\u099f\u09be\u09b6"},
      {"unotrish","\u098a\u09a8\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"trish","\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"ekotrish","\u098f\u0995\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"battish","\u09ac\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"tettrish","\u09a4\u09c7\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"choutrish","\u099a\u09cc\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"poitrish","\u09aa\u0981\u09af\u09bc\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"chhottrish","\u099b\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"shattrish","\u09b8\u09be\u0981\u0987\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"attrish","\u0986\u099f\u09a4\u09cd\u09b0\u09bf\u09b6"},
      {"unochollish","\u098a\u09a8\u099a\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"chollish","\u099a\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"ekchollish","\u098f\u0995\u099a\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"biyallish","\u09ac\u09bf\u09af\u09bc\u09be\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"tetallish","\u09a4\u09c7\u09a4\u09be\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"chuyallish","\u099a\u09c1\u09af\u09bc\u09be\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"poitallish","\u09aa\u0981\u09af\u09bc\u09a4\u09be\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"chhechollish","\u099b\u09c7\u099a\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"shatchollish","\u09b8\u09be\u09a4\u099a\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"atchollish","\u0986\u099f\u099a\u09b2\u09cd\u09b2\u09bf\u09b6"},
      {"unoponchash","\u098a\u09a8\u09aa\u099e\u09cd\u099a\u09be\u09b6"},
      {"ponchash","\u09aa\u099e\u09cd\u099a\u09be\u09b6"},
      {"ekanno","\u098f\u0995\u09be\u09a8\u09cd\u09a8"},
      {"bayanno","\u09ac\u09be\u09af\u09bc\u09be\u09a8\u09cd\u09a8"},
      {"tippanno","\u09a4\u09bf\u09aa\u09cd\u09aa\u09be\u09a8\u09cd\u09a8"},
      {"chuanno","\u099a\u09c1\u09af\u09bc\u09be\u09a8\u09cd\u09a8"},
      {"ponchanno","\u09aa\u099e\u09cd\u099a\u09be\u09a8\u09cd\u09a8"},
      {"chhappanno","\u099b\u09be\u09aa\u09cd\u09aa\u09be\u09a8\u09cd\u09a8"},
      {"shatanno","\u09b8\u09be\u09a4\u09be\u09a8\u09cd\u09a8"},
      {"atanno","\u0986\u099f\u09be\u09a8\u09cd\u09a8"},
      {"unoshait","\u098a\u09a8\u09b7\u09be\u099f"},
      {"shait","\u09b7\u09be\u099f"},
      {"eksotti","\u098f\u0995\u09b7\u099f\u09cd\u099f\u09bf"},
      {"basotti","\u09ac\u09be\u09b7\u099f\u09cd\u099f\u09bf"},
      {"teshotti","\u09a4\u09c7\u09b7\u099f\u09cd\u099f\u09bf"},
      {"choushotti","\u099a\u09cc\u09b7\u099f\u09cd\u099f\u09bf"},
      {"poishotti","\u09aa\u0981\u09af\u09bc\u09b7\u099f\u09cd\u099f\u09bf"},
      {"chheshotti","\u099b\u09c7\u09b7\u099f\u09cd\u099f\u09bf"},
      {"shatshotti","\u09b8\u09be\u09a4\u09b7\u099f\u09cd\u099f\u09bf"},
      {"atshotti","\u0986\u099f\u09b7\u099f\u09cd\u099f\u09bf"},
      {"unoshottor","\u098a\u09a8\u09b8\u09a4\u09cd\u09a4\u09b0"},
      {"shottor","\u09b8\u09a4\u09cd\u09a4\u09b0"},
      {"ekattor","\u098f\u0995\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"bahattor","\u09ac\u09be\u09b9\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"tehattor","\u09a4\u09c7\u09b9\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"chuattor","\u099a\u09c1\u09af\u09bc\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"pochattor","\u09aa\u0981\u099a\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"chhiattor","\u099b\u09bf\u09af\u09bc\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"shatattor","\u09b8\u09be\u09a4\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"atattor","\u0986\u099f\u09be\u09a4\u09cd\u09a4\u09b0"},
      {"ekashi","\u098f\u0995\u09be\u09b6\u09bf"},
      {"birashi","\u09ac\u09bf\u09b0\u09be\u09b6\u09bf"},
      {"tirashi","\u09a4\u09bf\u09b0\u09be\u09b6\u09bf"},
      {"churashi","\u099a\u09c1\u09b0\u09be\u09b6\u09bf"},
      {"pachashi","\u09aa\u0981\u099a\u09be\u09b6\u09bf"},
      {"chhiyashi","\u099b\u09bf\u09af\u09bc\u09be\u09b6\u09bf"},
      {"shatashi","\u09b8\u09be\u09a4\u09be\u09b6\u09bf"},
      {"atashi","\u0986\u099f\u09be\u09b6\u09bf"},
      {"unonobboi","\u098a\u09a8\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"nobboi","\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"ekanobboi","\u098f\u0995\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"biranobboi","\u09ac\u09bf\u09b0\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"tiranobboi","\u09a4\u09bf\u09b0\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"churanobboi","\u099a\u09c1\u09b0\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"pachanobboi","\u09aa\u0981\u099a\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"chhiyanobboi","\u099b\u09bf\u09af\u09bc\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"shatanobboi","\u09b8\u09be\u09a4\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"atanobboi","\u0986\u099f\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"niranobboi","\u09a8\u09bf\u09b0\u09be\u09a8\u09ac\u09cd\u09ac\u0987"},
      {"eksho","\u098f\u0995\u09b6\u09cb"},
      {"duisho","\u09a6\u09c1\u0987\u09b6\u09cb"},
      {"tinsho","\u09a4\u09bf\u09a8\u09b6\u09cb"},
      {"charsho","\u099a\u09be\u09b0\u09b6\u09cb"},
      {"pachsho","\u09aa\u09be\u0981\u099a\u09b6\u09cb"},
      {"chhoysho","\u099b\u09af\u09bc\u09b6\u09cb"},
      {"satsho","\u09b8\u09be\u09a4\u09b6\u09cb"},
      {"atsho","\u0986\u099f\u09b6\u09cb"},
      {"jacche","\u09af\u09be\u099a\u09cd\u099b\u09c7"},
      {"jacchi","\u09af\u09be\u099a\u09cd\u099b\u09bf"},
      {"jaccho","\u09af\u09be\u099a\u09cd\u099b\u09cb"},
      {"jacchen","\u09af\u09be\u099a\u09cd\u099b\u09c7\u09a8"},
      {"khacche","\u0996\u09be\u099a\u09cd\u099b\u09c7"},
      {"khacchi","\u0996\u09be\u099a\u09cd\u099b\u09bf"},
      {"ghumacche","\u0998\u09c1\u09ae\u09be\u099a\u09cd\u099b\u09c7"},
      {"ashlam","\u0986\u09b8\u09b2\u09be\u09ae"},
      {"ashlo","\u0986\u09b8\u09b2\u09cb"},
      {"porchhe","\u09aa\u09a1\u09bc\u099b\u09c7"},
      {"porchho","\u09aa\u09a1\u09bc\u099b\u09cb"},
      {"jaO","\u09af\u09be\u0993"},
      {"daO","\u09a6\u09be\u0993"},
      {"naO","\u09a8\u09be\u0993"},
      {"paO","\u09aa\u09be\u0993"}
    };
    static readonly string[][] Cons = new string[][] {
      new string[]{"kkh","\u0995\u09cd\u09b7"}, new string[]{"kx","\u0995\u09cd\u09b7"}, new string[]{"gg","\u099c\u09cd\u099e"}, new string[]{"jNG","\u099c\u09cd\u099e"}, new string[]{"cNG","\u099a\u09cd\u099e"},
      new string[]{"Ngk","\u0999\u09cd\u0995"}, new string[]{"Ngkh","\u0999\u09cd\u0996"}, new string[]{"Ngg","\u0999\u09cd\u0997"}, new string[]{"Nggh","\u0999\u09cd\u0998"}, new string[]{"Ngm","\u0999\u09cd\u09ae"},
      new string[]{"NGc","\u099e\u09cd\u099a"}, new string[]{"NGch","\u099e\u09cd\u099b"}, new string[]{"NGj","\u099e\u09cd\u099c"}, new string[]{"NGjh","\u099e\u09cd\u099d"},
      new string[]{"nk","\u0999\u09cd\u0995"}, new string[]{"nkh","\u0999\u09cd\u0996"}, new string[]{"nc","\u099e\u09cd\u099a"}, new string[]{"nch","\u099e\u09cd\u099b"}, new string[]{"nj","\u099e\u09cd\u099c"}, new string[]{"njh","\u099e\u09cd\u099d"},
      new string[]{"Ng","\u0999"}, new string[]{"NG","\u099e"}, new string[]{"kh","\u0996"}, new string[]{"gh","\u0998"}, new string[]{"ch","\u099b"}, new string[]{"jh","\u099d"},
      new string[]{"Th","\u09a0"}, new string[]{"Dh","\u09a2"}, new string[]{"Rh","\u09a2\u09bc"}, new string[]{"th","\u09a5"}, new string[]{"dh","\u09a7"},
      new string[]{"ph","\u09ab"}, new string[]{"bh","\u09ad"}, new string[]{"sh","\u09b6"}, new string[]{"Sh","\u09b7"},
      new string[]{"k","\u0995"}, new string[]{"g","\u0997"}, new string[]{"c","\u099a"}, new string[]{"j","\u099c"}, new string[]{"z","\u09af"},
      new string[]{"T","\u099f"}, new string[]{"D","\u09a1"}, new string[]{"N","\u09a3"}, new string[]{"t","\u09a4"}, new string[]{"d","\u09a6"},
      new string[]{"n","\u09a8"}, new string[]{"p","\u09aa"}, new string[]{"f","\u09ab"}, new string[]{"b","\u09ac"}, new string[]{"v","\u09ad"},
      new string[]{"m","\u09ae"}, new string[]{"r","\u09b0"}, new string[]{"R","\u09a1\u09bc"}, new string[]{"l","\u09b2"}, new string[]{"S","\u09b6"},
      new string[]{"s","\u09b8"}, new string[]{"h","\u09b9"}, new string[]{"Y","\u09af\u09bc"}, new string[]{"q","\u0995"}
    };
    static string VowInd(string k) {
      switch (k) {
        case "OI": return "\u0990"; case "OU": return "\u0994"; case "ee": return "\u0988"; case "oo": return "\u0989";
        case "aa": return "\u0986"; case "a": return "\u0986"; case "i": return "\u0987"; case "I": return "\u0988";
        case "u": return "\u0989"; case "U": return "\u098a"; case "e": return "\u098f"; case "O": return "\u0993";
        case "o": return "\u0985"; default: return null;
      }
    }
    static string VowKar(string k) {
      switch (k) {
        case "OI": return "\u09c8"; case "OU": return "\u09cc"; case "ee": return "\u09c0"; case "oo": return "\u09c1";
        case "aa": return "\u09be"; case "a": return "\u09be"; case "i": return "\u09bf"; case "I": return "\u09c0";
        case "u": return "\u09c1"; case "U": return "\u09c2"; case "e": return "\u09c7"; case "O": return "\u09cb";
        case "o": return ""; default: return null;
      }
    }
    static bool Starts(string w, int i, string k) {
      return i + k.Length <= w.Length && string.CompareOrdinal(w, i, k, 0, k.Length) == 0;
    }
    static string MatchCons(string w, int i) {
      string best = null;
      foreach (string[] pair in Cons) if (Starts(w, i, pair[0]) && (best == null || pair[0].Length > best.Length)) best = pair[0];
      return best;
    }
    static string ConsVal(string k) {
      foreach (string[] pair in Cons) if (pair[0] == k) return pair[1];
      return "";
    }
    static string MatchVow(string w, int i) {
      if (Starts(w, i, "rri")) return "rri";
      foreach (string k in new string[]{"OI","OU","ee","oo","aa"}) if (Starts(w, i, k)) return k;
      return VowInd(w[i].ToString()) != null ? w[i].ToString() : null;
    }
    static bool IsConsStart(string w, int i) {
      return i < w.Length && (MatchCons(w, i) != null || "ywxZ".IndexOf(w[i]) >= 0);
    }
    static string Normalize(string w) {
      StringBuilder sb = new StringBuilder();
      foreach (char c in w) sb.Append("ABCEFHKLMPQVWXJ".IndexOf(c) >= 0 ? char.ToLowerInvariant(c) : c);
      return sb.ToString();
    }
    // Mirror of transliterate.js suffixBreaks: natural verb suffixes do not
    // conjunct with the stem (korchi, likhte, janle, korlam, korlo, korbo).
    static string SuffixBreaks(string word) {
      string w = System.Text.RegularExpressions.Regex.Replace(word, "cch(?=[ieo])", "chh");
      w = System.Text.RegularExpressions.Regex.Replace(w,
        "([bcdfghjklmnpqrstvwxz])(chhi|chhe|chho|chhen|chi|che|cho|chen|chh|ch|c)$",
        m => m.Groups[1].Value + "`" + m.Groups[2].Value.Replace("chh", "ch"));
      w = System.Text.RegularExpressions.Regex.Replace(w,
        "([bcdfghjklmnpqrstvwxz])(lam|len|te|le|lo|ba|bi|bo|be|ben)$",
        m => m.Groups[1].Value + "`" + (m.Groups[2].Value == "lo" ? "lO" : m.Groups[2].Value == "bo" ? "bO" : m.Groups[2].Value));
      return w;
    }
    public static string Transliterate(string word) {
      if (string.IsNullOrEmpty(word)) return "";
      string hit;
      if (Autocorrect && Dict.TryGetValue(word, out hit)) return hit;
      word = Normalize(word);
      if (Autocorrect && Dict.TryGetValue(word, out hit)) return hit;
      if (Autocorrect) word = SuffixBreaks(word);
      StringBuilder o = new StringBuilder();
      int i = 0; bool lastCons = false, prevVowel = false, noConjunct = false, forceFull = false;
      while (i < word.Length) {
        char ch = word[i];
        if (ch >= '0' && ch <= '9') { o.Append((char)(0x09E6 + (ch - '0'))); i++; lastCons = false; prevVowel = false; continue; }
        if (Starts(word, i, ",,")) { o.Append("\u09cd\u200c"); i += 2; lastCons = false; prevVowel = false; noConjunct = true; continue; }
        if (Starts(word, i, "t``")) { o.Append((lastCons && !noConjunct ? "\u09cd" : "") + "\u09ce"); i += 3; lastCons = false; prevVowel = false; noConjunct = false; continue; }
        if (ch == '`' || ch == '\'') { i++; noConjunct = true; forceFull = true; continue; }
        if (ch == '^' || ch == '~') { o.Append("\u0981"); i++; continue; }
        if (ch == ':') {
          if (i + 1 < word.Length && word[i + 1] == '`') { o.Append(":"); i += 2; } else { o.Append("\u0983"); i++; }
          lastCons = false; prevVowel = false; continue;
        }
        if (ch == '$') { o.Append("\u09f3"); i++; lastCons = false; prevVowel = false; continue; }
        if (ch == ',') { o.Append(","); i++; lastCons = false; prevVowel = false; continue; }
        if (Starts(word, i, "rr") && !Starts(word, i, "rri") && (i + 2 >= word.Length || IsConsStart(word, i + 2))) {
          o.Append("\u09b0\u09cd"); i += 2; lastCons = false; prevVowel = false; noConjunct = true; continue;
        }
        if (Starts(word, i, "ng")) { o.Append("\u0982"); i += 2; lastCons = false; prevVowel = false; noConjunct = false; continue; }
        if (Starts(word, i, "aZ") && i == 0) { o.Append("\u0985\u09cd\u09af\u09be"); i += 2; lastCons = false; prevVowel = true; noConjunct = false; continue; }
        if (ch == 'y') {
          if (lastCons && !noConjunct) o.Append("\u09cd\u09af");
          else if (i == 0) o.Append("\u0987\u09af\u09bc");
          else o.Append("\u09af\u09bc");
          i++; lastCons = true; prevVowel = false; noConjunct = true; forceFull = false; continue;
        }
        if (ch == 'Z') {
          o.Append(lastCons && !noConjunct ? "\u09cd\u09af" : "\u09af\u09bc");
          i++; lastCons = true; prevVowel = false; noConjunct = true; forceFull = false; continue;
        }
        if (ch == 'w') {
          o.Append(lastCons && !noConjunct ? "\u09cd\u09ac" : "\u0993\u09af\u09bc");
          i++; lastCons = true; prevVowel = false; noConjunct = false; forceFull = false; continue;
        }
        if (ch == 'x') {
          o.Append((lastCons && !noConjunct ? "\u09cd" : "") + "\u0995\u09cd\u09b7");
          i++; lastCons = true; prevVowel = false; noConjunct = false; forceFull = false; continue;
        }
        if (Starts(word, i, "rri")) {
          o.Append(lastCons && !forceFull ? "\u09c3" : "\u098b");
          i += 3; lastCons = false; prevVowel = true; noConjunct = false; forceFull = false; continue;
        }
        // chh: word-initial = ছ (chhobi), medial = চ্ছ (ichha). Mirror of JS.
        if (Starts(word, i, "chh")) {
          if (i == 0) o.Append("\u099b");
          else o.Append((lastCons && !noConjunct ? "\u09cd" : "") + "\u099a\u09cd\u099b");
          i += 3; lastCons = true; prevVowel = false; noConjunct = false; forceFull = false; continue;
        }
        string ck = MatchCons(word, i);
        if (ck != null) {
          o.Append((lastCons && !noConjunct ? "\u09cd" : "") + ConsVal(ck));
          i += ck.Length; lastCons = true; prevVowel = false; noConjunct = false; forceFull = false; continue;
        }
        string vk = MatchVow(word, i);
        if (vk != null) {
          if (lastCons && !forceFull) o.Append(VowKar(vk));
          else if (prevVowel && vk == "a" && !forceFull) o.Append("\u09af\u09bc\u09be");
          else o.Append(VowInd(vk));
          i += vk.Length; lastCons = false; prevVowel = true; noConjunct = false; forceFull = false; continue;
        }
        o.Append(ch); i++; lastCons = false; prevVowel = false;
      }
      return o.ToString();
    }
  }
}
