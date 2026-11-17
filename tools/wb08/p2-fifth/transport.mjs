import assert from 'node:assert/strict';
import {win32} from 'node:path';
export function encodedCommand(script){const value=Buffer.from(script,'utf16le').toString('base64');assert.ok(value.length<7000,'ENCODED_COMMAND_TOO_LONG');return value;}
export function fileBootstrap(file,sha){
 assert.ok(win32.isAbsolute(file)&&file.endsWith('.ps1'),'ABSOLUTE_PS1');assert.match(sha,/^[a-f0-9]{64}$/u,'SHA256');
 const q=value=>"'"+value.replaceAll("'","''")+"'";
 return "$ErrorActionPreference='Stop';$p="+q(file)+";if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(sha)+"){throw 'STAGED_SCRIPT_SHA256'};& ([scriptblock]::Create([IO.File]::ReadAllText($p)))";
}
export function assertActionAvailable(mode,state){if(mode!=='fetch'&&Object.values(state).some(Boolean))throw Error('EXISTS_READ_RESULT_ONLY');}
