' Starts the Soul Ledger with no window at all. Used by Task Scheduler at logon and by ledger.bat start.
Dim shell, here
Set shell = CreateObject("WScript.Shell")
here = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = here
' window style 0 = hidden; False = do not wait
shell.Run "node --disable-warning=ExperimentalWarning replay\ledger.mjs", 0, False
