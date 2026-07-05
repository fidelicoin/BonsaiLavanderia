# Detecta una miniprinter térmica USB conectada y le crea una cola de
# impresión (Generic / Text Only) para poder mandarle ESC/POS crudo.
# Escribe el resultado como JSON en -ResultFile. Pensado para correr elevado.
param([string]$ResultFile, [string]$PrinterName)
$ErrorActionPreference = 'Stop'
$res = [ordered]@{ ok = $false; printer = ''; port = ''; message = '' }
try {
  # 1) Asegurar el driver passthrough (no gráfico, solo conducto RAW).
  if (-not (Get-PrinterDriver -Name 'Generic / Text Only' -ErrorAction SilentlyContinue)) {
    Add-PrinterDriver -Name 'Generic / Text Only'
  }

  # 2) Buscar dispositivos de impresión USB presentes (clase USBPRINT).
  $usedPorts = @(Get-Printer | Select-Object -ExpandProperty PortName)
  $devs = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue |
          Where-Object { $_.InstanceId -like 'USBPRINT\*' -and $_.Status -eq 'OK' }

  $found = $null
  foreach ($d in $devs) {
    $port = ($d.InstanceId -split '&')[-1]      # ...&USB004 -> USB004
    if ($port -match '^USB\d+$') {
      $found = [pscustomobject]@{ port = $port; name = $d.FriendlyName }
      if ($usedPorts -notcontains $port) { break }   # preferir un puerto sin cola
    }
  }

  if (-not $found) {
    $res.message = 'No se detecto ninguna miniprinter USB conectada. Verifica el cable y que este encendida.'
  }
  else {
    $existing = Get-Printer | Where-Object { $_.PortName -eq $found.port } | Select-Object -First 1
    if ($existing) {
      $res.ok = $true; $res.printer = $existing.Name; $res.port = $found.port
      $res.message = 'Ya habia una cola en este puerto; se reutiliza.'
    }
    else {
      $name = if ($PrinterName) { $PrinterName } else { ($found.name -replace '[^\w\- ]', '').Trim() }
      if (-not $name) { $name = 'Miniprinter Termica' }
      $base = $name; $i = 2
      while (Get-Printer -Name $name -ErrorAction SilentlyContinue) { $name = "$base $i"; $i++ }
      Add-Printer -Name $name -DriverName 'Generic / Text Only' -PortName $found.port
      $res.ok = $true; $res.printer = $name; $res.port = $found.port; $res.message = 'Cola creada.'
    }
  }
}
catch {
  $res.message = $_.Exception.Message
}
$json = ($res | ConvertTo-Json -Compress)
if ($ResultFile) { [System.IO.File]::WriteAllText($ResultFile, $json) } else { Write-Output $json }
