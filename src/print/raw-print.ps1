# Envía bytes crudos (ESC/POS) a una cola de impresión de Windows en modo RAW.
# Entradas por variables de entorno: TICKET_FILE (ruta .bin), TICKET_PRINTER (nombre de cola).
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public class RawPrinter{
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] public class DI{ [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;[MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;[MarshalAs(UnmanagedType.LPWStr)] public string pDataType;}
 [DllImport("winspool.Drv",EntryPoint="OpenPrinterW",SetLastError=true,CharSet=CharSet.Unicode)] public static extern bool OpenPrinter(string s,out IntPtr h,IntPtr p);
 [DllImport("winspool.Drv",EntryPoint="ClosePrinter")] public static extern bool ClosePrinter(IntPtr h);
 [DllImport("winspool.Drv",EntryPoint="StartDocPrinterW",CharSet=CharSet.Unicode)] public static extern bool StartDocPrinter(IntPtr h,int l,[In,MarshalAs(UnmanagedType.LPStruct)] DI d);
 [DllImport("winspool.Drv",EntryPoint="EndDocPrinter")] public static extern bool EndDocPrinter(IntPtr h);
 [DllImport("winspool.Drv",EntryPoint="StartPagePrinter")] public static extern bool StartPagePrinter(IntPtr h);
 [DllImport("winspool.Drv",EntryPoint="EndPagePrinter")] public static extern bool EndPagePrinter(IntPtr h);
 [DllImport("winspool.Drv",EntryPoint="WritePrinter")] public static extern bool WritePrinter(IntPtr h,IntPtr b,int c,out int w);
 public static bool Send(string pr,byte[] by){ IntPtr h; if(!OpenPrinter(pr,out h,IntPtr.Zero)) return false; var d=new DI(); d.pDocName="Ticket Bonsai"; d.pDataType="RAW"; bool ok=StartDocPrinter(h,1,d); if(ok){ StartPagePrinter(h); IntPtr p=Marshal.AllocCoTaskMem(by.Length); Marshal.Copy(by,0,p,by.Length); int w; ok=WritePrinter(h,p,by.Length,out w); Marshal.FreeCoTaskMem(p); EndPagePrinter(h);} EndDocPrinter(h); ClosePrinter(h); return ok;}
}
'@
$bytes = [System.IO.File]::ReadAllBytes($env:TICKET_FILE)
$printer = $env:TICKET_PRINTER
if ([string]::IsNullOrWhiteSpace($printer)) {
  $def = Get-CimInstance Win32_Printer | Where-Object { $_.Default } | Select-Object -First 1
  if ($def) { $printer = $def.Name }
}
if ([string]::IsNullOrWhiteSpace($printer)) { Write-Error 'No hay impresora seleccionada ni predeterminada'; exit 2 }
$ok = [RawPrinter]::Send($printer, $bytes)
if (-not $ok) { Write-Error "No se pudo enviar a '$printer'"; exit 1 }
