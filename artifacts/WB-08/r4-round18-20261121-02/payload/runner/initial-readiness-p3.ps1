# Read-only readiness tree observation. The caller supplies the product UIA root and install directory.

function Test-P3ProcessId($Value) {
    ($Value -is [int] -or $Value -is [long]) -and $Value -gt 0 -and $Value -le [int]::MaxValue
}

function Read-P3ReadinessProcess([int]$ProcessId) {
    $rows = @(Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = ' + $ProcessId) `
        -Property ProcessId,ParentProcessId,ExecutablePath,SessionId,CreationDate -ErrorAction Stop)
    if ($rows.Count -ne 1) { return }
    $process = $rows[0]
    if ($process.ProcessId -isnot [uint32] -or $process.ParentProcessId -isnot [uint32] -or
        $process.SessionId -isnot [uint32] -or $process.CreationDate -isnot [DateTime]) { return }
    $owner = Invoke-CimMethod -InputObject $process -MethodName GetOwnerSid -ErrorAction Stop
    if ($owner.ReturnValue -ne 0 -or $owner.Sid -isnot [string]) { return }
    @{
        pid = [long]$process.ProcessId
        parentPid = [long]$process.ParentProcessId
        exe = $process.ExecutablePath
        ownerSid = $owner.Sid
        session = [long]$process.SessionId
        startedUtc = $process.CreationDate.ToUniversalTime()
    }
}

function Read-P3ProcessProof([scriptblock]$ReadProcess, [int]$ProcessId) {
    try {
        $proof = & $ReadProcess $ProcessId
        if ($proof -isnot [hashtable] -or !(Test-P3ProcessId $proof.pid) -or $proof.pid -ne $ProcessId -or
            ($proof.parentPid -isnot [int] -and $proof.parentPid -isnot [long]) -or $proof.parentPid -lt 0 -or
            $proof.parentPid -gt [int]::MaxValue -or $proof.exe -isnot [string] -or !$proof.exe -or
            $proof.ownerSid -isnot [string] -or $proof.ownerSid -cnotmatch '^S-1-(?:[0-9]+-)*[0-9]+$' -or
            ($proof.session -isnot [int] -and $proof.session -isnot [long]) -or $proof.session -lt 0 -or
            $proof.startedUtc -isnot [DateTime] -or $proof.startedUtc.Kind -ne [DateTimeKind]::Utc) { return }
        # Copy the validated scalars so a later observation cannot mutate the first proof.
        @{
            pid = [int]$proof.pid
            parentPid = [int]$proof.parentPid
            exe = $proof.exe
            ownerSid = $proof.ownerSid
            session = [long]$proof.session
            startedUtc = $proof.startedUtc
        }
    } catch {
        # Lookup failures provide no ownership evidence.
        return
    }
}

function Resolve-P3OwnedChild([scriptblock]$ReadProcess, [int]$ProcessId, $MainProof) {
    $proof = Read-P3ProcessProof $ReadProcess $ProcessId
    $category = if (!$proof) { 'PROCESS_UNVERIFIED' }
    elseif ($proof.parentPid -ne $MainProof.pid) { 'PARENT_DIFFERS' }
    elseif (![string]::Equals($proof.exe, $MainProof.exe, [StringComparison]::OrdinalIgnoreCase)) { 'EXE_DIFFERS' }
    elseif ($proof.ownerSid -cne $MainProof.ownerSid) { 'ACCOUNT_DIFFERS' }
    elseif ($proof.session -ne $MainProof.session) { 'SESSION_DIFFERS' }
    elseif ($proof.startedUtc -lt $MainProof.startedUtc) { 'BIRTH_BEFORE_MAIN' }
    else { 'OWNED_CHILD' }
    [pscustomobject]@{ category = $category; proof = $proof }
}

function Test-P3SameProcess($Before, $After) {
    $null -ne $After -and $After.pid -eq $Before.pid -and $After.parentPid -eq $Before.parentPid -and
        [string]::Equals($After.exe, $Before.exe, [StringComparison]::OrdinalIgnoreCase) -and
        $After.ownerSid -ceq $Before.ownerSid -and $After.session -eq $Before.session -and
        $After.startedUtc -eq $Before.startedUtc
}

function Get-P3ReadinessType($Value) {
    if ($null -eq $Value) { return }
    $type = $Value.GetType().FullName
    if ($type -cin @('System.Int32', 'System.Int64', 'System.UInt32', 'System.Boolean', 'System.String',
        'System.Management.Automation.PSCustomObject', 'System.Windows.Automation.ControlType',
        'System.Windows.Automation.AutomationElement+AutomationElementInformation')) { return $type }
    'OTHER'
}

function Get-P3ReadinessError($ErrorRecord) {
    $exception = $ErrorRecord.Exception
    while ($exception.InnerException -and $exception.GetType().FullName -cin @('System.Reflection.TargetInvocationException',
        'System.Management.Automation.MethodInvocationException', 'System.Management.Automation.GetValueInvocationException')) {
        $exception = $exception.InnerException
    }
    $type = $exception.GetType().FullName
    if ($type -cnotin @('System.Windows.Automation.ElementNotAvailableException', 'System.UnauthorizedAccessException',
        'System.Management.Automation.RuntimeException', 'System.InvalidOperationException')) { $type = 'OTHER' }
    @{ type = $type; hresult = $exception.HResult }
}

function Read-P3ReadinessProperty($Object, [string]$Property, [hashtable]$Diag, [string]$Label = $Property) {
    try {
        if ($null -eq $Object) { throw 'P3_UIA_OBJECT_UNAVAILABLE' }
        $member = $Object.PSObject.Properties[$Property]
        if ($null -eq $member) { throw 'P3_UIA_PROPERTY_MISSING' }
        # Call the adapter getter explicitly so a CLR failure cannot be returned as an empty value.
        $value = $member.GetType().GetProperty('Value').GetValue($member, $null)
        $Diag.propertyTypes[$Label] = Get-P3ReadinessType $value
        return ,$value
    } catch {
        $errorView = Get-P3ReadinessError $_
        if (!$Diag.propertyTypes.ContainsKey($Label)) { $Diag.propertyTypes[$Label] = $null }
        $Diag.property = $Label
        $Diag.subCondition = 'PROPERTY_READ_FAILED'
        $Diag.errorType = $errorView.type
        $Diag.hresult = $errorView.hresult
        throw 'P3_UIA_PROPERTY_UNAVAILABLE'
    }
}

function Get-P3ReadinessTree {
    param(
        [Parameter(Mandatory)]$Main,
        [Parameter(Mandatory)][string]$Install,
        [ValidateRange(1, 1800)][int]$Limit = 1800,
        [scriptblock]$ReadElements = {
            param($Root)
            $Root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        },
        [scriptblock]$ReadProcess = {
            param($ProcessId)
            Read-P3ReadinessProcess $ProcessId
        },
        [scriptblock]$ResolveOwnedChild = $ReadProcess
    )
    $ErrorActionPreference = 'Stop'
    $diag = @{
        stage = 'MAIN'; failedIndex = $null; failedPidCategory = $null; subCondition = $null
        property = $null; propertyTypes = @{}; errorType = $null; hresult = $null
        enumeratedCount = $null; readCount = 0; complete = $false
    }
    $blocked = [ordered]@{
        status = 'BLOCKED'; reason = $null; complete = $false; count = $null; elements = @()
        mainPid = $null; limit = $Limit; ownedChildCount = 0; caseLabelCount = 0; createButtonCount = 0
        busy = @(); errors = @(); treeDiagnostics = $diag
    }
    $reason = 'R17_READINESS_TREE_MAIN_UNAVAILABLE'
    try {
        if ($Install -cnotmatch '^[A-Za-z]:\\' -or
            ![string]::Equals([IO.Path]::GetFullPath($Install).TrimEnd('\'), $Install.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) {
            $diag.subCondition = 'INSTALL_INVALID'
            throw $reason
        }
        $expectedExe = [IO.Path]::Combine($Install, 'runtime\electron\electron.exe')
        $current = Read-P3ReadinessProperty $Main 'Current' $diag
        $mainPid = Read-P3ReadinessProperty $current 'ProcessId' $diag
        if (!(Test-P3ProcessId $mainPid)) {
            $diag.subCondition = 'MAIN_PID_INVALID'; $diag.property = 'ProcessId'
            throw $reason
        }
        $mainProof = Read-P3ProcessProof $ReadProcess $mainPid
        if (!$mainProof -or ![string]::Equals($mainProof.exe, $expectedExe, [StringComparison]::OrdinalIgnoreCase)) {
            $diag.subCondition = 'MAIN_PROCESS_UNVERIFIED'; $diag.property = 'ProcessId'
            $diag.failedPidCategory = if ($mainProof) { 'EXE_DIFFERS' } else { 'PROCESS_UNVERIFIED' }
            throw $reason
        }

        $diag.stage = 'ENUMERATE'
        $diag.propertyTypes = @{}
        $reason = 'R17_READINESS_TREE_MEASUREMENT_UNAVAILABLE'
        $elements = @(& $ReadElements $Main)
        $diag.enumeratedCount = $elements.Count
        if ($elements.Count -gt $Limit) {
            $diag.subCondition = 'LIMIT_EXCEEDED'
            $reason = 'R17_READINESS_TREE_LIMIT_EXCEEDED'
            throw $reason
        }

        $diag.stage = 'NODE'
        $nodeFailure = 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN'
        $reason = $nodeFailure
        $children = [ordered]@{}
        $rows = [Collections.Generic.List[object]]::new()
        $busy = [Collections.Generic.List[int]]::new()
        $errors = [Collections.Generic.List[int]]::new()
        $ownedChildCount = 0
        $caseLabelCount = 0
        $createButtonCount = 0
        $controlTypes = @(
            'ControlType.AppBar', 'ControlType.Button', 'ControlType.Calendar', 'ControlType.CheckBox',
            'ControlType.ComboBox', 'ControlType.Custom', 'ControlType.DataGrid', 'ControlType.DataItem',
            'ControlType.Document', 'ControlType.Edit', 'ControlType.Group', 'ControlType.Header',
            'ControlType.HeaderItem', 'ControlType.Hyperlink', 'ControlType.Image', 'ControlType.List',
            'ControlType.ListItem', 'ControlType.Menu', 'ControlType.MenuBar', 'ControlType.MenuItem',
            'ControlType.Pane', 'ControlType.ProgressBar', 'ControlType.RadioButton', 'ControlType.ScrollBar',
            'ControlType.SemanticZoom', 'ControlType.Separator', 'ControlType.Slider', 'ControlType.Spinner',
            'ControlType.SplitButton', 'ControlType.StatusBar', 'ControlType.Tab', 'ControlType.TabItem',
            'ControlType.Table', 'ControlType.Text', 'ControlType.Thumb', 'ControlType.TitleBar',
            'ControlType.ToolBar', 'ControlType.ToolTip', 'ControlType.Tree', 'ControlType.TreeItem',
            'ControlType.Window'
        )
        for ($index = 0; $index -lt $elements.Count; $index++) {
            $diag.failedIndex = $index
            $diag.failedPidCategory = $null
            $diag.propertyTypes = @{}
            $element = $elements[$index]
            $current = Read-P3ReadinessProperty $element 'Current' $diag
            $password = Read-P3ReadinessProperty $current 'IsPassword' $diag
            if ($password -isnot [bool] -or $password) {
                $diag.subCondition = if ($password -is [bool]) { 'PASSWORD_TRUE' } else { 'PASSWORD_NOT_BOOL' }
                $diag.property = 'IsPassword'
                $reason = 'R17_READINESS_TREE_UNEXPECTED_PASSWORD_OR_UNAVAILABLE'
                throw $reason
            }
            $nodePid = Read-P3ReadinessProperty $current 'ProcessId' $diag
            if (!(Test-P3ProcessId $nodePid)) {
                $diag.subCondition = if ($nodePid -is [int] -or $nodePid -is [long]) { 'PID_OUT_OF_RANGE' } else { 'PID_NOT_INTEGER' }
                $diag.property = 'ProcessId'
                throw $reason
            }
            $ownedChild = $nodePid -ne $mainPid
            $category = 'MAIN_PROCESS'
            if ($ownedChild) {
                $key = [string]$nodePid
                if (!$children.Contains($key)) {
                    $ownership = Resolve-P3OwnedChild $ResolveOwnedChild $nodePid $mainProof
                    if ($ownership.category -cne 'OWNED_CHILD') {
                        $diag.subCondition = 'PID_DIFFERS'; $diag.property = 'ProcessId'
                        $diag.failedPidCategory = $ownership.category
                        throw $reason
                    }
                    $children[$key] = @{ proof = $ownership.proof; index = $index; pidType = $diag.propertyTypes.ProcessId }
                }
                $category = 'OWNED_CHILD'
            }
            $diag.failedPidCategory = $category
            $name = Read-P3ReadinessProperty $current 'Name' $diag
            $automationId = Read-P3ReadinessProperty $current 'AutomationId' $diag
            $controlType = Read-P3ReadinessProperty $current 'ControlType' $diag
            $type = Read-P3ReadinessProperty $controlType 'ProgrammaticName' $diag 'ControlType.ProgrammaticName'
            $enabled = Read-P3ReadinessProperty $current 'IsEnabled' $diag
            $offscreen = Read-P3ReadinessProperty $current 'IsOffscreen' $diag
            $invalid = if ($name -isnot [string]) { 'NAME_NOT_STRING', 'Name' }
            elseif ($automationId -isnot [string]) { 'AUTOMATION_ID_NOT_STRING', 'AutomationId' }
            elseif ($type -isnot [string]) { 'CONTROL_TYPE_NOT_STRING', 'ControlType.ProgrammaticName' }
            elseif ($type -cnotin $controlTypes) { 'CONTROL_TYPE_NOT_ALLOWED', 'ControlType.ProgrammaticName' }
            elseif ($enabled -isnot [bool]) { 'ENABLED_NOT_BOOL', 'IsEnabled' }
            elseif ($offscreen -isnot [bool]) { 'OFFSCREEN_NOT_BOOL', 'IsOffscreen' }
            if ($invalid) {
                $diag.subCondition = $invalid[0]; $diag.property = $invalid[1]
                throw $reason
            }

            if ($ownedChild -and ($automationId -ieq 'case-label' -or $name -ceq '创建工作区')) {
                $diag.subCondition = 'CONTROL_REQUIRES_MAIN_PID'
                $diag.property = if ($automationId -ieq 'case-label') { 'AutomationId' } else { 'Name' }
                throw $reason
            }
            $afterNode = Read-P3ReadinessProperty $element 'Current' $diag
            $afterPid = Read-P3ReadinessProperty $afterNode 'ProcessId' $diag
            if (!(Test-P3ProcessId $afterPid) -or $afterPid -ne $nodePid) {
                $diag.subCondition = 'PID_CHANGED'; $diag.property = 'ProcessId'
                throw $reason
            }
            if ($ownedChild) { $ownedChildCount++ }
            if ($automationId -ceq 'case-label' -and $type -ceq 'ControlType.Edit') { $caseLabelCount++ }
            if ($name -ceq '创建工作区' -and $type -ceq 'ControlType.Button') { $createButtonCount++ }
            if ($type -ceq 'ControlType.Text' -and $name -match '^正在(?:处理工作区操作|读取工作区|加载工作区|打开工作区)') {
                $busy.Add($index)
            }
            if ($name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|已阻止继续处理') { $errors.Add($index) }
            $rows.Add([ordered]@{
                index = $index; pid = $nodePid; pidCategory = $category
                type = $type.Substring('ControlType.'.Length); enabled = $enabled; offscreen = $offscreen
            })
            $diag.readCount++
        }

        $diag.stage = 'FINAL_IDENTITY'
        foreach ($child in $children.Values) {
            $after = Read-P3ProcessProof $ResolveOwnedChild $child.proof.pid
            if (!(Test-P3SameProcess $child.proof $after)) {
                $diag.failedIndex = $child.index
                $diag.failedPidCategory = 'OWNED_CHILD'
                $diag.subCondition = 'CHILD_PROCESS_CHANGED'; $diag.property = 'ProcessId'
                $diag.propertyTypes = @{ ProcessId = $child.pidType }
                throw $reason
            }
        }
        $diag.failedIndex = $null
        $diag.failedPidCategory = 'MAIN_PROCESS'
        $diag.propertyTypes = @{}
        $reason = 'R17_READINESS_TREE_CHANGED'
        $afterMain = Read-P3ReadinessProperty $Main 'Current' $diag
        $afterPid = Read-P3ReadinessProperty $afterMain 'ProcessId' $diag
        if (!(Test-P3ProcessId $afterPid) -or $afterPid -ne $mainPid) {
            $diag.subCondition = 'MAIN_PID_CHANGED'; $diag.property = 'ProcessId'
            throw $reason
        }
        $afterProof = Read-P3ProcessProof $ReadProcess $mainPid
        if (!(Test-P3SameProcess $mainProof $afterProof)) {
            $diag.subCondition = 'MAIN_PROCESS_CHANGED'; $diag.property = 'ProcessId'
            throw $reason
        }
        $diag.stage = 'COMPLETE'
        $diag.failedPidCategory = $null
        $diag.complete = $true
        [pscustomobject][ordered]@{
            status = $(if ($errors.Count) { 'BLOCKED' } elseif ($busy.Count) { 'PENDING_INITIAL_STATUS' } else { 'OBSERVED' })
            reason = $(if ($errors.Count) { 'PRODUCT_ERROR' })
            complete = $true; count = $elements.Count; elements = $rows.ToArray()
            mainPid = $mainPid; limit = $Limit; ownedChildCount = $ownedChildCount
            caseLabelCount = $caseLabelCount; createButtonCount = $createButtonCount
            busy = $busy.ToArray(); errors = $errors.ToArray(); treeDiagnostics = $diag
        }
    } catch {
        if (!$diag.errorType) {
            $errorView = Get-P3ReadinessError $_
            $diag.errorType = $errorView.type
            $diag.hresult = $errorView.hresult
        }
        $blocked.reason = $reason
        [pscustomobject]$blocked
    }
}
