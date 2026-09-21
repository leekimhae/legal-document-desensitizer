import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const repo = resolve('.');
const quote = value => '@"' + value.replaceAll('"', '""') + '"';
export function buildRecovery({ installRoot, recoveryRoot, ids, output, integrity }) {
  assert.ok(ids.length > 0 && new Set(ids).size === ids.length);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  mkdirSync(output, { recursive: true });
  let source = readFileSync(join(repo, 'desktop/native/SidecarHost.cs'), 'utf8');
  const start = source.indexOf('    static void Recover(Dictionary<string,object> d)');
  const end = source.indexOf('    public static int Main()', start);
  assert.ok(start > 0 && end > start);
  const replacement = `    // One-off test-state maintenance: fixed roots and an exact job allowlist.
    static void Recover(Dictionary<string,object> d) {
        if(JobId!=null)Fail("HOST_STATE");
        Keys(d,"protocolVersion","type","installRoot","recoveryRoot");SetRoots(d);
        if(!Install.Equals(${quote(resolve(installRoot))},StringComparison.OrdinalIgnoreCase) ||
           !Recovery.Equals(${quote(resolve(recoveryRoot))},StringComparison.OrdinalIgnoreCase))Fail("HOST_PATH");
        var allowed=new HashSet<string>(new string[]{${ids.map(quote).join(',')}},StringComparer.Ordinal);
        var records=new List<string>();var profiles=new List<string>();var sids=new List<SecurityIdentifier>();
        // Validate and pin EVERY record before changing ANY permission.
        foreach(string path in Directory.EnumerateFiles(Recovery,"*.sidecar.json")) {
            string id=Path.GetFileName(path).Replace(".sidecar.json","");Uuid(id);
            if(!allowed.Remove(id))Fail("HOST_CLEANUP");
            var record=PinFile(path);
            if(record.Length>4096)Fail("HOST_CLEANUP");
            byte[] bytes=new byte[(int)record.Length];Exact(record,bytes,0,bytes.Length);
            var data=StrictJson(bytes);
            if(!RecoveryEngine(data)||Text(data,"jobId")!=id||Text(data,"installKey")!=InstallKey())Fail("HOST_CLEANUP");
            string profile=ProfileName(id);IntPtr sid=IntPtr.Zero;
            try {if(DeriveAppContainerSidFromAppContainerName(profile,out sid)<0)Fail("HOST_PROFILE");sids.Add(new SecurityIdentifier(sid));}
            finally {if(sid!=IntPtr.Zero)FreeSid(sid);}
            records.Add(path);profiles.Add(profile);
        }
        if(allowed.Count!=0)Fail("HOST_CLEANUP");
        RecoveryTargets();
        using(var mutex=new Mutex(false,"Global\\\\CaseRedactor.SidecarAcl")) {
            bool held=false;
            try {
                try{held=mutex.WaitOne(60000);}catch(AbandonedMutexException){held=true;}
                if(!held)Fail("HOST_BUSY");
                foreach(string target in Targets) {
                    bool directory=Directory.Exists(target);
                    FileSystemSecurity security=directory?(FileSystemSecurity)Directory.GetAccessControl(target,AccessControlSections.Access):File.GetAccessControl(target,AccessControlSections.Access);
                    bool changed=false;
                    var present=new HashSet<string>(StringComparer.Ordinal);
                    foreach(FileSystemAccessRule rule in security.GetAccessRules(true,true,typeof(SecurityIdentifier)))present.Add(rule.IdentityReference.Value);
                    foreach(var sid in sids)if(present.Contains(sid.Value)){security.PurgeAccessRules(sid);changed=true;}
                    if(!changed)continue;
                    if(directory)Directory.SetAccessControl(target,(DirectorySecurity)security);else File.SetAccessControl(target,(FileSecurity)security);
                }
            } finally {if(held)mutex.ReleaseMutex();}
        }
        // Journals survive any ACL failure, so ordinary recovery remains possible.
        Targets.Clear();ReleasePins();
        for(int i=0;i<records.Count;i++){Profile=profiles[i];DeleteProfile();File.Delete(records[i]);}
        Event("recovered","jobs",records.Count);
    }
`;
  source = source.slice(0, start) + replacement + source.slice(end);
  const marker = 'var d=Decode(bytes);string type=Text(d,"type");';
  assert.equal(source.split(marker).length, 2);
  source = source.replace(marker, marker + 'if(type!="host.recover")Fail("HOST_STATE");');
  const file = join(output, 'BatchRecovery.cs');
  writeFileSync(file, source);
  const exe = join(output, 'BatchRecovery.exe');
  const result = spawnSync('C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',
    ['/nologo','/optimize+','/codepage:65001','/platform:x64','/target:exe','/reference:System.Web.Extensions.dll',`/out:${exe}`,file,integrity], { encoding:'utf8', windowsHide:true });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return exe;
}
