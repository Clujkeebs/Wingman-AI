// The one line that brings the program for their computer (helper/) there. The line holds a word that works once and for ten minutes, so there is
// nothing to type in and no key to see. The program itself comes from the project's releases, and is run only when its sum is right.
/** Where the finished program lies. */
export const RELEASES: string = process.env.WINGMAN_COMPUTER_RELEASES ?? "https://github.com/Clujkeebs/Wingman-AI/releases/download/computers-latest/";
export const lines = (url: string, ticket: string) => ({ mac: `curl -fsSL ${url}/helper/${ticket} | sh`, windows: `irm ${url}/helper/${ticket}.ps1 | iex` });
const OK = /^https?:\/\/[A-Za-z0-9.:-]+$/, WORD = /^[\w-]{20,60}$/;
export function script(url: string, ticket: string, windows: boolean): string | null {
  if (!OK.test(url) || !WORD.test(ticket)) return null;
  if (!windows) return `#!/bin/sh
# Lets your own Wingman use this Mac: open things, find files, see the screen. It is one program in ~/.wingman that starts when you sign in.
# Take it off again with: ~/.wingman/wingman off
set -e
main() {
  [ "$(uname)" = Darwin ] || { echo "This line is for a Mac."; exit 1; }
  case "$(uname -m)" in arm64) f=wingman-darwin-arm64 ;; *) f=wingman-darwin-amd64 ;; esac
  d="$HOME/.wingman"; mkdir -p "$d"; chmod 700 "$d"
  echo "Getting Wingman for this Mac..."
  curl -fsSL -o "$d/new" "${RELEASES}$f"
  want=$(curl -fsSL "${RELEASES}sums.txt" | awk -v f="$f" '$2 == f || $2 == "*" f { print $1 }')
  have=$(shasum -a 256 "$d/new" | awk '{ print $1 }')
  if [ -z "$want" ] || [ "$want" != "$have" ]; then rm -f "$d/new"; echo "It didn't arrive whole. Paste the line once more."; exit 1; fi
  chmod 755 "$d/new"; to=wingman
  # The Mac gave its permissions to the program that is there already. It stays, and runs the new version inside.
  if [ -x "$d/wingman" ]; then to=newer; fi
  mv -f "$d/new" "$d/$to"
  "$d/$to" join "${url}" "${ticket}"
}
main
`;
  return `# Lets your own Wingman use this PC: open things, find files, see the screen. It is one program that starts when you sign in.
# Take it off again with: & "$env:LOCALAPPDATA\\Wingman\\wingman.exe" off
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $d = Join-Path $env:LOCALAPPDATA 'Wingman'; $f = 'wingman-windows-amd64.exe'; $exe = Join-Path $d 'wingman.exe'; $new = Join-Path $d 'new.exe'; $sums = Join-Path $d 'sums.txt'; $said = Join-Path $d 'said.txt'
  New-Item -ItemType Directory -Force $d | Out-Null
  Write-Host 'Getting Wingman for this PC...'
  Invoke-WebRequest -UseBasicParsing -Uri "${RELEASES}$f" -OutFile $new
  Invoke-WebRequest -UseBasicParsing -Uri "${RELEASES}sums.txt" -OutFile $sums
  $want = Get-Content $sums | Where-Object { $_ -match ('\\*?' + [regex]::Escape($f) + '\\s*$') } | ForEach-Object { ($_ -split '\\s+')[0] } | Select-Object -First 1
  if (-not $want -or (Get-FileHash $new -Algorithm SHA256).Hash -ne $want) { Remove-Item $new -Force; Write-Host "It didn't arrive whole. Paste the line once more."; return }
  Get-Process wingman -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 400
  Move-Item -Force $new $exe
  $p = Start-Process $exe -ArgumentList 'join', '${url}', '${ticket}' -PassThru -WindowStyle Hidden -RedirectStandardOutput $said
  $p.WaitForExit(); Get-Content $said -Encoding UTF8; Remove-Item $said, $sums -Force -ErrorAction SilentlyContinue
}
`;
}
