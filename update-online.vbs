Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run "cmd /c """"C:\Program Files\nodejs\node.exe"" """ & dir & "\tools\update-online.js"" > """ & dir & "\.work\update.log"" 2>&1""", 0, False
