; Uninstalling also removes "Start with Windows". Updates run the uninstaller too, and must keep it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.saeedhussain.isle06"
  ${endIf}
!macroend
