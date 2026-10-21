# 名前の囲みの試し（DEC-049・DEC-053）を回す。OpenAI の鍵を聞いて、このスクリプトの中だけで使い、終わったら消す。
# 使い方: このフォルダで  ./run-names.ps1  。鍵を聞かれたら貼り付けて Enter
Set-Location $PSScriptRoot

$value = Read-Host 'OpenAI（GPT）の鍵' -MaskInput
if (-not $value) { Write-Host '鍵が無いので回さない'; exit 1 }
Set-Item -Path Env:OPENAI_API_KEY -Value $value.Trim()
Remove-Variable value

try {
  node names.mjs
} finally {
  Remove-Item -Path Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
  Write-Host '鍵はこのターミナルから消した。終わったら「回した」と知らせてください。'
}
