Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\Lenovo\OneDrive - Solvex Solutions Pty Ltd\Documents\pers\BusWid"
WshShell.Run "cmd /c npm start", 0, False
