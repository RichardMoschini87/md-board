Option Explicit
' Avvia MD Board dentro WSL, senza finestra di console e senza eseguibili
' Windows non firmati (utile con Smart App Control attivo).

Dim sh, fso, here, exec, wslPath, cmd

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)

On Error Resume Next
Set exec = sh.Exec("wsl.exe -e wslpath -a """ & here & """")
If Err.Number <> 0 Then
  MsgBox "WSL non disponibile su questo PC." & vbCrLf & vbCrLf & _
         "Alternativa: estrai lo zip e avvia installa-md-board.bat.", 16, "MD Board"
  WScript.Quit 1
End If
wslPath = Trim(exec.StdOut.ReadAll())
On Error GoTo 0

If wslPath = "" Then
  MsgBox "Impossibile convertire il percorso in formato WSL." & vbCrLf & _
         "Percorso: " & here, 16, "MD Board"
  WScript.Quit 1
End If

cmd = "wsl.exe -e bash -lc ""cd '" & wslPath & "' && ./avvia-wsl.sh"""
sh.CurrentDirectory = here
sh.Run cmd, 0, False
