# Okkhor v5 true keyboard hook (Windows WH_KEYBOARD_LL via C#).
# F2 toggles Bangla/English ANYWHERE (no overlay). F8 = voice (reported to Electron).
# Bangla mode: roman letters are suppressed, live Bangla is sent with SendInput
# KEYEVENTF_UNICODE, previous rendering replaced with grapheme-count backspaces.
# Injected events (LLKHF_INJECTED) are ignored so our own output never loops.
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Okkhor {
  public static class Hook {
    static bool bangla = false;
    static string buffer = "";
    static int prevGraphemes = 0;
    static IntPtr hookId = IntPtr.Zero;
    static LowLevelKeyboardProc proc = HookCallback;

    delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public KEYBDINPUT ki; }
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
    [DllImport("user32.dll")] static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);
    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    const int WH_KEYBOARD_LL = 13;
    const int WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101, WM_SYSKEYDOWN = 0x0104, WM_SYSKEYUP = 0x0105;
    const uint LLKHF_INJECTED = 0x10;
    const uint KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_UNICODE = 0x0004;

    static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
    static void Emit(string s) { Console.WriteLine(s); Console.Out.Flush(); }
    static void Reset() { buffer = ""; prevGraphemes = 0; }

    static void SetMode(bool bn) {
      bangla = bn; Reset();
      Emit(bangla ? "MODE bn" : "MODE en");
    }

    static void SendKeys(INPUT[] inputs) {
      if (inputs.Length > 0) SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    }
    static INPUT KeyInput(ushort vk, ushort scan, uint flags) {
      INPUT i = new INPUT(); i.type = 1;
      i.ki.wVk = vk; i.ki.wScan = scan; i.ki.dwFlags = flags; i.ki.time = 0; i.ki.dwExtraInfo = IntPtr.Zero;
      return i;
    }
    static void Render() {
      string bn = buffer.Length == 0 ? "" : Phonetic.Transliterate(buffer);
      List<INPUT> list = new List<INPUT>();
      for (int k = 0; k < prevGraphemes; k++) {
        list.Add(KeyInput(0x08, 0, 0));
        list.Add(KeyInput(0x08, 0, KEYEVENTF_KEYUP));
      }
      foreach (char c in bn) {
        list.Add(KeyInput(0, (ushort)c, KEYEVENTF_UNICODE));
        list.Add(KeyInput(0, (ushort)c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
      }
      SendKeys(list.ToArray());
      prevGraphemes = bn.Length == 0 ? 0 : new StringInfo(bn).LengthInTextElements;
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
          || c == '`' || c == '\'' || c == '~' || c == ':';
    }

    static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
      if (nCode < 0) return CallNextHookEx(hookId, nCode, wParam, lParam);
      KBDLLHOOKSTRUCT kb = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
      if ((kb.flags & LLKHF_INJECTED) != 0) return CallNextHookEx(hookId, nCode, wParam, lParam);
      int msg = wParam.ToInt32();
      bool isDown = (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN);
      bool isUp = (msg == WM_KEYUP || msg == WM_SYSKEYUP);
      uint vk = kb.vkCode;

      if (vk == 0x71) { // F2: Bangla <-> English, everywhere, no overlay
        if (isDown) SetMode(!bangla);
        return (IntPtr)1;
      }
      if (vk == 0x77) { // F8: voice, Electron handles mic + paste at cursor
        if (isDown) Emit("F8");
        return (IntPtr)1;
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

    public static void Run() {
      Thread stdin = new Thread(delegate() {
        string line;
        while ((line = Console.ReadLine()) != null) {
          line = line.Trim().ToUpperInvariant();
          if (line == "TOGGLE") SetMode(!bangla);
          else if (line == "BN") SetMode(true);
          else if (line == "EN") SetMode(false);
          else if (line == "QUIT") Environment.Exit(0);
        }
        Environment.Exit(0); // Electron closed the pipe: do not linger
      });
      stdin.IsBackground = true;
      stdin.Start();

      using (System.Diagnostics.Process p = System.Diagnostics.Process.GetCurrentProcess())
      using (System.Diagnostics.ProcessModule m = p.MainModule) {
        hookId = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(m.ModuleName), 0);
      }
      if (hookId == IntPtr.Zero) { Emit("ERROR hook-failed"); return; }
      Emit("READY en");
      MSG msg;
      while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { }
      UnhookWindowsHookEx(hookId);
    }
  }

  // Port of transliterate.js (Avro-like rules + common-word dictionary).
  public static class Phonetic {
    static readonly Dictionary<string, string> Dict = new Dictionary<string, string> {
      {"omar","\u0993\u09ae\u09b0"},
      {"alida","\u0986\u09b2\u09c0\u09a6\u09be"},
      {"bangladesh","\u09ac\u09be\u0982\u09b2\u09be\u09a6\u09c7\u09b6"},
      {"dhaka","\u09a2\u09be\u0995\u09be"},
      {"school","\u09b8\u09cd\u0995\u09c1\u09b2"},
      {"bhalobasha","\u09ad\u09be\u09b2\u09cb\u09ac\u09be\u09b8\u09be"},
      {"bhalobashi","\u09ad\u09be\u09b2\u09cb\u09ac\u09be\u09b8\u09bf"},
      {"sundor","\u09b8\u09c1\u09a8\u09cd\u09a6\u09b0"},
      {"shundor","\u09b8\u09c1\u09a8\u09cd\u09a6\u09b0"},
      {"manush","\u09ae\u09be\u09a8\u09c1\u09b7"},
      {"chhobi","\u099b\u09ac\u09bf"},
      {"chobi","\u099b\u09ac\u09bf"},
      {"ongko","\u0985\u0999\u09cd\u0995"},
      {"chandra","\u099a\u09a8\u09cd\u09a6\u09cd\u09b0"},
      {"surjo","\u09b8\u09c2\u09b0\u09cd\u09af"},
      {"surya","\u09b8\u09c2\u09b0\u09cd\u09af"},
      {"brishti","\u09ac\u09c3\u09b7\u09cd\u099f\u09bf"},
      {"aajke","\u0986\u099c\u0995\u09c7"},
      {"ajke","\u0986\u099c\u0995\u09c7"},
      {"kalke","\u0995\u09be\u09b2\u0995\u09c7"},
      {"ekhon","\u098f\u0996\u09a8"},
      {"tokhon","\u09a4\u0996\u09a8"},
      {"kokhon","\u0995\u0996\u09a8"},
      {"jekhane","\u09af\u09c7\u0996\u09be\u09a8\u09c7"},
      {"sekhane","\u09b8\u09c7\u0996\u09be\u09a8\u09c7"},
      {"ekhane","\u098f\u0996\u09be\u09a8\u09c7"},
      {"kothay","\u0995\u09cb\u09a5\u09be\u09af\u09bc"},
      {"keno","\u0995\u09c7\u09a8"},
      {"kivabe","\u0995\u09c0\u09ad\u09be\u09ac\u09c7"},
      {"kibhabe","\u0995\u09c0\u09ad\u09be\u09ac\u09c7"},
      {"ki","\u0995\u09bf"},
      {"kee","\u0995\u09c0"},
      {"ami","\u0986\u09ae\u09bf"},
      {"tumi","\u09a4\u09c1\u09ae\u09bf"},
      {"apni","\u0986\u09aa\u09a8\u09bf"},
      {"se","\u09b8\u09c7"},
      {"tara","\u09a4\u09be\u09b0\u09be"},
      {"amra","\u0986\u09ae\u09b0\u09be"},
      {"tomra","\u09a4\u09cb\u09ae\u09b0\u09be"},
      {"amar","\u0986\u09ae\u09be\u09b0"},
      {"tomar","\u09a4\u09cb\u09ae\u09be\u09b0"},
      {"tomake","\u09a4\u09cb\u09ae\u09be\u0995\u09c7"},
      {"amake","\u0986\u09ae\u09be\u0995\u09c7"},
      {"apnake","\u0986\u09aa\u09a8\u09be\u0995\u09c7"},
      {"take","\u09a4\u09be\u0995\u09c7"},
      {"taderke","\u09a4\u09be\u09a6\u09c7\u09b0\u0995\u09c7"},
      {"apnar","\u0986\u09aa\u09a8\u09be\u09b0"},
      {"tar","\u09a4\u09be\u09b0"},
      {"tader","\u09a4\u09be\u09a6\u09c7\u09b0"},
      {"amader","\u0986\u09ae\u09be\u09a6\u09c7\u09b0"},
      {"bhalo","\u09ad\u09be\u09b2\u09cb"},
      {"kharap","\u0996\u09be\u09b0\u09be\u09aa"},
      {"boro","\u09ac\u09a1\u09bc"},
      {"chhoto","\u099b\u09cb\u099f"},
      {"choto","\u099b\u09cb\u099f"},
      {"notun","\u09a8\u09a4\u09c1\u09a8"},
      {"purano","\u09aa\u09c1\u09b0\u09a8\u09cb"},
      {"purono","\u09aa\u09c1\u09b0\u09a8\u09cb"},
      {"prothom","\u09aa\u09cd\u09b0\u09a5\u09ae"},
      {"dwitiyo","\u09a6\u09cd\u09ac\u09bf\u09a4\u09c0\u09af\u09bc"},
      {"tritiyo","\u09a4\u09c3\u09a4\u09c0\u09af\u09bc"},
      {"sesh","\u09b6\u09c7\u09b7"},
      {"shesh","\u09b6\u09c7\u09b7"},
      {"shuru","\u09b6\u09c1\u09b0\u09c1"},
      {"suru","\u09b6\u09c1\u09b0\u09c1"},
      {"kaj","\u0995\u09be\u099c"},
      {"kora","\u0995\u09b0\u09be"},
      {"kori","\u0995\u09b0\u09bf"},
      {"koro","\u0995\u09b0\u09cb"},
      {"koren","\u0995\u09b0\u09c7\u09a8"},
      {"kore","\u0995\u09b0\u09c7"},
      {"hobe","\u09b9\u09ac\u09c7"},
      {"holo","\u09b9\u09b2\u09cb"},
      {"ache","\u0986\u099b\u09c7"},
      {"achi","\u0986\u099b\u09bf"},
      {"acho","\u0986\u099b\u09cb"},
      {"achen","\u0986\u099b\u09c7\u09a8"},
      {"chhilo","\u099b\u09bf\u09b2"},
      {"chilo","\u099b\u09bf\u09b2"},
      {"nai","\u09a8\u09be\u0987"},
      {"nei","\u09a8\u09c7\u0987"},
      {"na","\u09a8\u09be"},
      {"ha","\u09b9\u09cd\u09af\u09be\u0981"},
      {"hya","\u09b9\u09cd\u09af\u09be\u0981"},
      {"thik","\u09a0\u09bf\u0995"},
      {"bhul","\u09ad\u09c1\u09b2"},
      {"dhonnobad","\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6"},
      {"dhonyobad","\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6"},
      {"kemon","\u0995\u09c7\u09ae\u09a8"},
      {"kamon","\u0995\u09c7\u09ae\u09a8"},
      {"bhaloachi","\u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf"},
      {"nam","\u09a8\u09be\u09ae"},
      {"bari","\u09ac\u09be\u09a1\u09bc\u09bf"},
      {"ghor","\u0998\u09b0"},
      {"dokan","\u09a6\u09cb\u0995\u09be\u09a8"},
      {"bajar","\u09ac\u09be\u099c\u09be\u09b0"},
      {"rasta","\u09b0\u09be\u09b8\u09cd\u09a4\u09be"},
      {"sohor","\u09b6\u09b9\u09b0"},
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
      {"machh","\u09ae\u09be\u099b"},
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
      {"shondha","\u09b8\u09a8\u09cd\u09a7\u09cd\u09af\u09be"},
      {"rat","\u09b0\u09be\u09a4"},
      {"din","\u09a6\u09bf\u09a8"},
      {"soptaho","\u09b8\u09aa\u09cd\u09a4\u09be\u09b9"},
      {"mash","\u09ae\u09be\u09b8"},
      {"bochhor","\u09ac\u099b\u09b0"},
      {"bochor","\u09ac\u099b\u09b0"},
      {"aaj","\u0986\u099c"},
      {"aj","\u0986\u099c"},
      {"kal","\u0995\u09be\u09b2"},
      {"goto","\u0997\u09a4"},
      {"agami","\u0986\u0997\u09be\u09ae\u09c0"},
      {"baba","\u09ac\u09be\u09ac\u09be"},
      {"ma","\u09ae\u09be"},
      {"maa","\u09ae\u09be"},
      {"bhai","\u09ad\u09be\u0987"},
      {"bon","\u09ac\u09cb\u09a8"},
      {"chele","\u099b\u09c7\u09b2\u09c7"},
      {"meye","\u09ae\u09c7\u09af\u09bc\u09c7"},
      {"bondhu","\u09ac\u09a8\u09cd\u09a7\u09c1"},
      {"stri","\u09b8\u09cd\u09a4\u09cd\u09b0\u09c0"},
      {"bou","\u09ac\u0989"},
      {"shami","\u09b8\u09cd\u09ac\u09be\u09ae\u09c0"},
      {"sontan","\u09b8\u09a8\u09cd\u09a4\u09be\u09a8"},
      {"baccha","\u09ac\u09be\u099a\u09cd\u099a\u09be"},
      {"bachcha","\u09ac\u09be\u099a\u09cd\u099a\u09be"},
      {"manushjon","\u09ae\u09be\u09a8\u09c1\u09b7\u099c\u09a8"},
      {"lok","\u09b2\u09cb\u0995"},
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
      {"chhaya","\u099b\u09be\u09af\u09bc\u09be"},
      {"alo","\u0986\u09b2\u09cb"},
      {"ondhokar","\u0985\u09a8\u09cd\u09a7\u0995\u09be\u09b0"},
      {"akash","\u0986\u0995\u09be\u09b6"},
      {"mati","\u09ae\u09be\u099f\u09bf"},
      {"gachh","\u0997\u09be\u099b"},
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
      {"hasi","\u09b9\u09be\u09b8\u09bf"},
      {"ghum","\u0998\u09c1\u09ae"},
      {"sopno","\u09b8\u09cd\u09ac\u09aa\u09cd\u09a8"},
      {"shopno","\u09b8\u09cd\u09ac\u09aa\u09cd\u09a8"},
      {"chinta","\u099a\u09bf\u09a8\u09cd\u09a4\u09be"},
      {"buddhi","\u09ac\u09c1\u09a6\u09cd\u09a7\u09bf"},
      {"gyan","\u099c\u09cd\u099e\u09be\u09a8"},
      {"shikkha","\u09b6\u09bf\u0995\u09cd\u09b7\u09be"},
      {"sikkha","\u09b6\u09bf\u0995\u09cd\u09b7\u09be"},
      {"porashona","\u09aa\u09a1\u09bc\u09be\u09b6\u09cb\u09a8\u09be"},
      {"pora","\u09aa\u09a1\u09bc\u09be"},
      {"lekha","\u09b2\u09c7\u0996\u09be"},
      {"likhi","\u09b2\u09bf\u0996\u09bf"},
      {"pori","\u09aa\u09a1\u09bc\u09bf"},
      {"jani","\u099c\u09be\u09a8\u09bf"},
      {"jano","\u099c\u09be\u09a8\u09cb"},
      {"janen","\u099c\u09be\u09a8\u09c7\u09a8"},
      {"bujhi","\u09ac\u09c1\u099d\u09bf"},
      {"bujhlam","\u09ac\u09c1\u099d\u09b2\u09be\u09ae"},
      {"chai","\u099a\u09be\u0987"},
      {"chao","\u099a\u09be\u0993"},
      {"chan","\u099a\u09be\u09a8"},
      {"lagbe","\u09b2\u09be\u0997\u09ac\u09c7"},
      {"laglo","\u09b2\u09be\u0997\u09b2\u09cb"},
      {"parbo","\u09aa\u09be\u09b0\u09ac\u09cb"},
      {"pari","\u09aa\u09be\u09b0\u09bf"},
      {"paren","\u09aa\u09be\u09b0\u09c7\u09a8"},
      {"jabo","\u09af\u09be\u09ac\u09cb"},
      {"jai","\u09af\u09be\u0987"},
      {"asbo","\u0986\u09b8\u09ac\u09cb"},
      {"asi","\u0986\u09b8\u09bf"},
      {"asho","\u0986\u09b8\u09cb"},
      {"asen","\u0986\u09b8\u09c7\u09a8"},
      {"thaki","\u09a5\u09be\u0995\u09bf"},
      {"thako","\u09a5\u09be\u0995\u09cb"},
      {"thaken","\u09a5\u09be\u0995\u09c7\u09a8"},
      {"dekhi","\u09a6\u09c7\u0996\u09bf"},
      {"dekho","\u09a6\u09c7\u0996\u09cb"},
      {"dekhen","\u09a6\u09c7\u0996\u09c7\u09a8"},
      {"shuni","\u09b6\u09c1\u09a8\u09bf"},
      {"shono","\u09b6\u09cb\u09a8\u09cb"},
      {"shonen","\u09b6\u09cb\u09a8\u09c7\u09a8"},
      {"boli","\u09ac\u09b2\u09bf"},
      {"bolo","\u09ac\u09b2\u09cb"},
      {"bolen","\u09ac\u09b2\u09c7\u09a8"},
      {"khai","\u0996\u09be\u0987"},
      {"khao","\u0996\u09be\u0993"},
      {"khan","\u0996\u09be\u09a8"},
      {"ghumai","\u0998\u09c1\u09ae\u09be\u0987"},
      {"achha","\u0986\u099a\u09cd\u099b\u09be"},
      {"accha","\u0986\u099a\u09cd\u099b\u09be"},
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
      {"sob","\u09b8\u09ac"},
      {"shobai","\u09b8\u09ac\u09be\u0987"},
      {"sobai","\u09b8\u09ac\u09be\u0987"},
      {"keu","\u0995\u09c7\u0989"},
      {"kichhu","\u0995\u09bf\u099b\u09c1"},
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
      {"gaan","\u0997\u09be\u09a8"},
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
      {"osudh","\u0993\u09b7\u09c1\u09a7"},
      {"rog","\u09b0\u09cb\u0997"},
      {"sustho","\u09b8\u09c1\u09b8\u09cd\u09a5"},
      {"shustho","\u09b8\u09c1\u09b8\u09cd\u09a5"},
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
      {"sorir","\u09b6\u09b0\u09c0\u09b0"},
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
      {"mehmaan","\u09ae\u09c7\u09b9\u09ae\u09be\u09a8"}
    };
    static readonly string[][] Cons = new string[][] {
      new string[]{"kkh","\u0995\u09cd\u09b7"}, new string[]{"gy","\u099c\u09cd\u099e"}, new string[]{"jng","\u099c\u09cd\u099e"},
      new string[]{"kh","\u0996"}, new string[]{"gh","\u0998"}, new string[]{"chh","\u099b"}, new string[]{"ch","\u099b"},
      new string[]{"jh","\u099d"}, new string[]{"Th","\u09a0"}, new string[]{"Dh","\u09a2"}, new string[]{"Rh","\u09a2\u09bc"},
      new string[]{"th","\u09a5"}, new string[]{"dh","\u09a7"}, new string[]{"ph","\u09ab"}, new string[]{"bh","\u09ad"},
      new string[]{"sh","\u09b6"}, new string[]{"Sh","\u09b7"}, new string[]{"k","\u0995"}, new string[]{"g","\u0997"},
      new string[]{"c","\u099a"}, new string[]{"j","\u099c"}, new string[]{"z","\u099c"}, new string[]{"T","\u099f"},
      new string[]{"D","\u09a1"}, new string[]{"N","\u09a3"}, new string[]{"t","\u09a4"}, new string[]{"d","\u09a6"},
      new string[]{"n","\u09a8"}, new string[]{"p","\u09aa"}, new string[]{"f","\u09ab"}, new string[]{"b","\u09ac"},
      new string[]{"v","\u09ad"}, new string[]{"m","\u09ae"}, new string[]{"r","\u09b0"}, new string[]{"R","\u09a1\u09bc"},
      new string[]{"l","\u09b2"}, new string[]{"S","\u09b7"}, new string[]{"s","\u09b8"}, new string[]{"h","\u09b9"},
      new string[]{"q","\u0995"}
    };
    static string VowInd(string k) {
      switch (k) {
        case "oi": return "\u0990"; case "ou": return "\u0994"; case "ee": return "\u0988";
        case "oo": return "\u098a"; case "aa": return "\u0986"; case "a": return "\u0986";
        case "i": return "\u0987"; case "I": return "\u0988"; case "u": return "\u0989";
        case "U": return "\u098a"; case "e": return "\u098f"; case "O": return "\u0993";
        case "o": return "\u0985"; default: return null;
      }
    }
    static string VowKar(string k) {
      switch (k) {
        case "oi": return "\u09c8"; case "ou": return "\u09cc"; case "ee": return "\u09c0";
        case "oo": return "\u09c2"; case "aa": return "\u09be"; case "a": return "\u09be";
        case "i": return "\u09bf"; case "I": return "\u09c0"; case "u": return "\u09c1";
        case "U": return "\u09c2"; case "e": return "\u09c7"; case "O": return "\u09cb";
        case "o": return ""; default: return null;
      }
    }
    static string MatchCons(string w, int i) {
      foreach (string[] pair in Cons) {
        string k = pair[0];
        if (i + k.Length <= w.Length && string.CompareOrdinal(w, i, k, 0, k.Length) == 0) return k;
      }
      return null;
    }
    static string ConsVal(string k) {
      foreach (string[] pair in Cons) if (pair[0] == k) return pair[1];
      return "";
    }
    static string MatchVow(string w, int i) {
      foreach (string k in new string[]{"oi","ou","ee","oo","aa"}) {
        if (i + k.Length <= w.Length && string.CompareOrdinal(w, i, k, 0, k.Length) == 0) return k;
      }
      return VowInd(w[i].ToString()) != null ? w[i].ToString() : null;
    }
    static bool IsConsStart(string w, int i) {
      return i < w.Length && (MatchCons(w, i) != null || "ywx".IndexOf(w[i]) >= 0);
    }
    static bool Starts(string w, int i, string k) {
      return i + k.Length <= w.Length && string.CompareOrdinal(w, i, k, 0, k.Length) == 0;
    }

    public static string Transliterate(string word) {
      string low = word.ToLowerInvariant();
      string hit;
      if (Dict.TryGetValue(low, out hit)) return hit;
      StringBuilder outSb = new StringBuilder();
      int i = 0; bool lastCons = false, noConjunct = false;
      while (i < word.Length) {
        char ch = word[i];
        if (ch >= '0' && ch <= '9') { outSb.Append((char)(0x09E6 + (ch - '0'))); i++; lastCons = false; continue; }
        if (ch == '\'') { i++; noConjunct = true; continue; }
        if (ch == '`') { outSb.Append("\u09cd"); i++; lastCons = false; noConjunct = true; continue; }
        if (ch == '~') { outSb.Append("\u0981"); i++; continue; }
        if (ch == ':') { outSb.Append("\u0983"); i++; lastCons = false; continue; }
        if (Starts(word, i, "ng") && !Starts(word, i, "ngg")) {
          int after = i + 2;
          if (i == 0 || (after < word.Length && MatchVow(word, after) != null)
              || (after < word.Length && "kg".IndexOf(word[after]) >= 0)) {
            outSb.Append("\u0999"); lastCons = true;
          } else { outSb.Append("\u0982"); lastCons = false; }
          i += 2; noConjunct = false; continue;
        }
        if (Starts(word, i, "ri") && !lastCons && (i == 0 || !IsConsStart(word, i - 1))) {
          outSb.Append("\u098b"); i += 2; lastCons = false; continue;
        }
        if (ch == 'y') {
          if (lastCons) outSb.Append((noConjunct ? "" : "\u09cd") + "\u09af");
          else if (i == 0) outSb.Append("\u09af");
          else outSb.Append("\u09df");
          i++; lastCons = true; noConjunct = false; continue;
        }
        if (ch == 'w') { outSb.Append((lastCons && !noConjunct ? "\u09cd" : "") + "\u0993\u09df"); i++; lastCons = true; noConjunct = false; continue; }
        if (ch == 'x') { outSb.Append((lastCons && !noConjunct ? "\u09cd" : "") + "\u0995\u09cd\u09b8"); i++; lastCons = true; noConjunct = false; continue; }
        if (ch == 'r' && i > 0 && !lastCons && IsConsStart(word, i + 1) && !Starts(word, i, "ri")) {
          outSb.Append("\u09b0\u09cd"); i++; lastCons = false; noConjunct = true; continue;
        }
        string ck = MatchCons(word, i);
        if (ck != null) {
          outSb.Append((lastCons && !noConjunct ? "\u09cd" : "") + ConsVal(ck));
          i += ck.Length; lastCons = true; noConjunct = false; continue;
        }
        string vk = MatchVow(word, i);
        if (vk != null) {
          if (lastCons) outSb.Append(vk == "o" && i + 1 == word.Length ? "\u09cb" : VowKar(vk));
          else outSb.Append(vk == "o" && i > 0 ? "\u0993" : VowInd(vk));
          i += vk.Length; lastCons = false; noConjunct = false; continue;
        }
        outSb.Append(ch); i++; lastCons = false;
      }
      return outSb.ToString();
    }
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[Okkhor.Hook]::Run()
