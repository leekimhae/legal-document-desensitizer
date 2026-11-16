$ErrorActionPreference='Stop'
$rows=@(foreach($p in @(Get-Process -Name python,MineruHost,SidecarHost -ErrorAction SilentlyContinue)){
 try{if(!$p.Path -or !$p.Path.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)){continue}
 [ordered]@{pid=$p.Id;name=$p.ProcessName;path=$p.Path;session=$p.SessionId;startedUtc=$p.StartTime.ToUniversalTime().ToString('o');cpuSeconds=$p.CPU;workingSetBytes=$p.WorkingSet64;privateBytes=$p.PrivateMemorySize64;threads=$p.Threads.Count;handles=$p.HandleCount;hasExited=$p.HasExited}
 }catch{[ordered]@{pid=$p.Id;readError=$_.Exception.GetType().FullName}}
})
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');install=$Install;workers=$rows;businessAction=$false}
