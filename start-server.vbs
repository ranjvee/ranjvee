Set WshShell = CreateObject("WScript.Shell")
Set FileSystem = CreateObject("Scripting.FileSystemObject")
ProjectDirectory = FileSystem.GetParentFolderName(WScript.ScriptFullName)
LogDirectory = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\HSLNextBus"

If Not FileSystem.FolderExists(LogDirectory) Then
  FileSystem.CreateFolder(LogDirectory)
End If

WshShell.CurrentDirectory = ProjectDirectory
WshShell.Run "cmd.exe /c npm.cmd start >> """ & LogDirectory & "\startup.log"" 2>&1", 0, False
