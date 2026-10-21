# 名前の囲みの試しを Claude Haiku 5.5 で回す（今の指示文 V0・各5回＝30本）。Anthropic の鍵を聞いて、このスクリプトの中だけで使い、終わったら消す。
# 使い方: このフォルダで  ./run-names-haiku.ps1  。鍵を聞かれたら貼り付けて Enter
Set-Location $PSScriptRoot

$value = Read-Host 'Anthropic（Claude）の鍵' -MaskInput
if (-not $value) { Write-Host '鍵が無いので回さない'; exit 1 }
Set-Item -Path Env:ANTHROPIC_API_KEY -Value $value.Trim()
Remove-Variable value
$env:NAMES_MODEL = 'haiku'
$env:NAMES_VARIANTS = 'V0'

try {
  if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }
  node names.mjs
} finally {
  Remove-Item -Path Env:ANTHROPIC_API_KEY -ErrorAction SilentlyContinue
  Remove-Item -Path Env:NAMES_MODEL -ErrorAction SilentlyContinue
  Remove-Item -Path Env:NAMES_VARIANTS -ErrorAction SilentlyContinue
  Write-Host '鍵はこのターミナルから消した。終わったら「回した」と知らせてください。'
}
