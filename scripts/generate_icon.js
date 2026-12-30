const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.join(__dirname, '..');
const srcPng = path.join(rootDir, 'assets', 'logo-source.png');
const outIconPng = path.join(rootDir, 'assets', 'icon.png');
const outIconIco = path.join(rootDir, 'assets', 'icon.ico');
const outPublicLogo = path.join(rootDir, 'public', 'logo.png');

if (!fs.existsSync(srcPng)) {
  throw new Error('Missing assets/logo-source.png');
}

const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile('${srcPng.replace(/'/g, "''")}')
function Save-ResizedPng([System.Drawing.Bitmap]$img, [int]$sz, [string]$outPath) {
  $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $ia = New-Object System.Drawing.Imaging.ImageAttributes
  $ia.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
  $dest = New-Object System.Drawing.Rectangle(0, 0, $sz, $sz)
  $g.DrawImage($img, $dest, 0, 0, $img.Width, $img.Height, [System.Drawing.GraphicsUnit]::Pixel, $ia)
  $ia.Dispose()
  $g.Dispose()
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
Save-ResizedPng $src 256 '${outIconPng.replace(/'/g, "''")}'
Save-ResizedPng $src 128 '${outPublicLogo.replace(/'/g, "''")}'
$tmpDir = Join-Path $env:TEMP ("pm_ico_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
$sizes = @(16, 24, 32, 48, 64, 128, 256)
$entries = @()
foreach ($sz in $sizes) {
  $p = Join-Path $tmpDir "$sz.png"
  Save-ResizedPng $src $sz $p
  $entries += [pscustomobject]@{ Size = $sz; Bytes = [System.IO.File]::ReadAllBytes($p) }
}
$src.Dispose()
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$entries.Count)
$offset = 6 + ($entries.Count * 16)
foreach ($e in $entries) {
  $dim = if ($e.Size -ge 256) { [byte]0 } else { [byte]$e.Size }
  $bw.Write($dim); $bw.Write($dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32)
  $bw.Write([uint32]$e.Bytes.Length); $bw.Write([uint32]$offset)
  $offset += $e.Bytes.Length
}
foreach ($e in $entries) { $bw.Write($e.Bytes) }
$bw.Flush()
[System.IO.File]::WriteAllBytes('${outIconIco.replace(/'/g, "''")}', $ms.ToArray())
$bw.Dispose(); $ms.Dispose()
Remove-Item -Recurse -Force $tmpDir
`;

execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'inherit' });
console.log('Generated assets/icon.png, assets/icon.ico, and public/logo.png from assets/logo-source.png');
