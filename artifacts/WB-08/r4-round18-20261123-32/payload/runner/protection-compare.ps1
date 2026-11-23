function ConvertTo-R18ProtectionJson($Value) {
    ConvertTo-Json -InputObject $Value -Depth 24 -Compress
}

function Test-R18StartupRouteRecovery($Recovery, $InitialExit, [string]$ExpectedRun) {
    if (!$Recovery -or !$InitialExit -or $Recovery.run -cne $ExpectedRun -or
        $Recovery.pid -le 0 -or $Recovery.pid -ne $InitialExit.pid -or
        $Recovery.startedUtc -cne $InitialExit.startedUtc) { return $false }
    $routeRows = @($Recovery.routeRecords)
    if ($routeRows.Count -ne 1 -or $routeRows[0].phase -cne 'route-records' -or
        $routeRows[0].outcome -cne 'passed' -or $null -ne $routeRows[0].code -or
        @(Get-R18ProtectionKeys $routeRows[0]) -cnotcontains 'code') { return $false }
    try {
        $started = [DateTimeOffset]::Parse($Recovery.startedUtc)
        $written = [DateTimeOffset]::Parse($Recovery.lastWriteUtc)
        $captured = [DateTimeOffset]::Parse($Recovery.capturedUtc)
        # Capture before the first close and before a subsequent launch can replace the log.
        $written -ge $started -and $written -le $captured -and
            $captured -le [DateTimeOffset]::Parse($InitialExit.exitUtc)
    } catch { $false }
}

function Get-R18RemovedProtectionRows($BeforeRows, $AfterRows) {
    $remaining = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($row in $BeforeRows) { $remaining.Add($row.path, $row) }
    foreach ($row in $AfterRows) {
        if (!$remaining.ContainsKey($row.path) -or
            (ConvertTo-R18ProtectionJson $remaining[$row.path]) -cne (ConvertTo-R18ProtectionJson $row)) {
            throw 'R18_PROTECTED_PATH_CHANGED'
        }
        $null = $remaining.Remove($row.path)
    }
    $remaining.Values
}

function Get-R18ProtectionKeys($Snapshot) {
    if ($Snapshot -is [Collections.IDictionary]) { $Snapshot.Keys }
    else { $Snapshot.PSObject.Properties.Name }
}

function Compare-R18GuestProtection($Before, $After, $Recovery, $InitialExit, [string]$ExpectedRun) {
    $result = [ordered]@{status='MISMATCH';rawUnchanged=$false;routeRecordsPassed=$false;removedDirectories=0;removedFiles=0}
    if (!$Before -or !$After) { return $result }
    $result.routeRecordsPassed = Test-R18StartupRouteRecovery $Recovery $InitialExit $ExpectedRun
    if ((ConvertTo-R18ProtectionJson $Before) -ceq (ConvertTo-R18ProtectionJson $After)) {
        $result.status = 'MATCH'
        $result.rawUnchanged = $true
        return $result
    }
    if (!$result.routeRecordsPassed) { return $result }

    $beforeKeys = @(Get-R18ProtectionKeys $Before)
    $afterKeys = @(Get-R18ProtectionKeys $After)
    if ((ConvertTo-R18ProtectionJson $beforeKeys) -cne (ConvertTo-R18ProtectionJson $afterKeys)) { return $result }
    foreach ($key in $beforeKeys) {
        if ($key -ceq 'existingCases') { continue }
        if ((ConvertTo-R18ProtectionJson $Before.$key) -cne (ConvertTo-R18ProtectionJson $After.$key)) { return $result }
    }

    $beforeCases = @($Before.existingCases)
    $afterCases = @($After.existingCases)
    if ($beforeCases.Count -ne $afterCases.Count) { return $result }
    $removedDirectories = @()
    $removedFiles = @()
    for ($index = 0; $index -lt $beforeCases.Count; $index++) {
        $oldCase = $beforeCases[$index]
        $newCase = $afterCases[$index]
        if ((ConvertTo-R18ProtectionJson $oldCase) -ceq (ConvertTo-R18ProtectionJson $newCase)) { continue }
        $caseKeys = 'root','directories','files'
        if ($removedDirectories.Count -or $oldCase.root -cne $newCase.root -or
            ((Get-R18ProtectionKeys $oldCase) -join ',') -cne ($caseKeys -join ',') -or
            ((Get-R18ProtectionKeys $newCase) -join ',') -cne ($caseKeys -join ',')) { return $result }
        try {
            $removedDirectories = @(Get-R18RemovedProtectionRows $oldCase.directories $newCase.directories)
            $removedFiles = @(Get-R18RemovedProtectionRows $oldCase.files $newCase.files)
        } catch { return $result }
        if ($removedDirectories.Count -ne 1) { return $result }
        $deleted = $removedDirectories[0].path
        $expectedPath = '\A' + [regex]::Escape($oldCase.root) +
            '\\02_解析中间产物\\[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\\region-input\z'
        if ($deleted -cnotmatch $expectedPath) { return $result }
        $prefix = $deleted + '\'
        $directFile = '\A' + [regex]::Escape($prefix) + '(?!\.{1,2}\z)[^\x00-\x1f\\/:*?"<>|]+\z'
        if (@($removedFiles | Where-Object {$_.path -cnotmatch $directFile}).Count) { return $result }
        foreach ($row in @($newCase.directories) + @($newCase.files)) {
            if ($row.path.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { return $result }
        }
    }
    if ($removedDirectories.Count -eq 1) {
        $result.status = 'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP'
        $result.removedDirectories = 1
        $result.removedFiles = $removedFiles.Count
    }
    $result
}
