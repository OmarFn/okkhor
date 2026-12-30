# Voice model (model-bn) is ~73 MB and not in git. Obtain the sherpa-onnx
# Bangla Zipformer transducer files (encoder/decoder/joiner.onnx, tokens.txt)
# from the release portable zip or your model archive, place them in model-bn\,
# then verify:  node tools/check-build-files.js
# Expected SHA-256 values are pinned in tools/check-build-files.js.
param([string]$ZipPath)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if ($ZipPath) {
  Expand-Archive -Path $ZipPath -DestinationPath "$env:TEMP\okkhor-model" -Force
  $src = Get-ChildItem "$env:TEMP\okkhor-model" -Recurse -Directory -Filter model-bn | Select-Object -First 1
  if (-not $src) { throw 'model-bn folder not found in zip' }
  New-Item -ItemType Directory -Force "$root\model-bn" | Out-Null
  Copy-Item "$($src.FullName)\*" "$root\model-bn\" -Force
}
node "$root\tools\check-build-files.js"
