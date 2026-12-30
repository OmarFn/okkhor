Unicode True
!include "MUI2.nsh"

Name "Okkhor"
OutFile "dist\Okkhor-Setup-1.0.0.exe"
InstallDir "$LOCALAPPDATA\Programs\Okkhor"
RequestExecutionLevel user
SetCompressor zlib
VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "Okkhor"
VIAddVersionKey "FileDescription" "Okkhor Setup - Bangla Unicode typing"
VIAddVersionKey "CompanyName" "MD Omar Faruque"
VIAddVersionKey "FileVersion" "1.0.0.0"

!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Okkhor.exe"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  ; Close running Okkhor first, otherwise Okkhor.exe is locked
  ; ("Error opening file for writing" during upgrade).
  nsExec::Exec 'taskkill /F /IM Okkhor.exe'
  Sleep 800
  SetOutPath "$INSTDIR"
  File /r "dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\Okkhor.lnk" "$INSTDIR\Okkhor.exe" "" "$INSTDIR\Okkhor.exe" 0
  CreateDirectory "$SMPROGRAMS\Okkhor"
  CreateShortcut "$SMPROGRAMS\Okkhor\Okkhor.lnk" "$INSTDIR\Okkhor.exe" "" "$INSTDIR\Okkhor.exe" 0
  CreateShortcut "$SMPROGRAMS\Okkhor\Uninstall.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Okkhor" "DisplayName" "Okkhor"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Okkhor" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Okkhor" "DisplayVersion" "1.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Okkhor" "Publisher" "MD Omar Faruque"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Okkhor" "DisplayIcon" "$INSTDIR\Okkhor.exe"
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM Okkhor.exe'
  Sleep 800
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\Okkhor.lnk"
  RMDir /r "$SMPROGRAMS\Okkhor"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Okkhor"
SectionEnd
