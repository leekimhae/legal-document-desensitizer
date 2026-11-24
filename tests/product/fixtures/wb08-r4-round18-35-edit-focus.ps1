param([string]$RunnerRoot,[string]$Mode)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'POWERSHELL_51_REQUIRED'}

# Stand-ins for the UIA and Win32 boundaries. The runner's selector, polling,
# workspace binding, edit function and fault serializer are loaded below.
Add-Type -TypeDefinition @'
using System;
using System.Windows.Automation;

public static class FocusFixture {
    public static string Mode;
    public static int ForegroundReads, ForegroundRequests, FocusRequests, ClipboardReads, ClipboardWrites, Keys, Pasted;
    public static AutomationElement Main, Field, Other;
    public static string ClipboardText = "original-clipboard";
    public static void Initialize(string mode) {
        Mode = mode;
        Main = new AutomationElement("bound-main", 17, false);
        Field = new AutomationElement("actor-input", 0, mode == "password");
        Other = new AutomationElement(mode == "control-drift" ? "actor-input" : "other-edit", 0, false);
        Main.Child = Field;
    }
}
namespace System.Windows.Automation {
    public class ElementNotAvailableException : Exception {}
    public class Condition {
        public static readonly Condition TrueCondition = new Condition();
    }
    public class PropertyCondition : Condition {
        public PropertyCondition(object property, object value) {}
    }
    public enum TreeScope { Descendants }
    public class ControlType {
        public static readonly ControlType Edit = new ControlType();
        public string ProgrammaticName { get { return "ControlType.Edit"; } }
    }
    public class ValuePattern {
        public static readonly object Pattern = new object();
        public ValuePattern Current { get { return this; } }
        public bool IsReadOnly { get { return false; } }
        public string Value = "";
    }
    public class AutomationElement {
        public static readonly object ControlTypeProperty = new object();
        public AutomationElement Child;
        public AutomationElement Current { get { return this; } }
        public string Name;
        public int NativeWindowHandle;
        public int ProcessId { get { return 123; } }
        public bool IsEnabled { get { return true; } }
        public ControlType ControlType { get { return ControlType.Edit; } }
        public bool IsPassword {
            get { return password || (this == FocusFixture.Field && FocusFixture.Mode == "password-drift" && FocusFixture.FocusRequests > 0); }
        }
        public static AutomationElement FocusedElement {
            get {
                return FocusFixture.Mode == "unfocused" || FocusFixture.ForegroundReads < 2
                    ? FocusFixture.Other : FocusFixture.Field;
            }
        }
        private readonly bool password;
        private readonly ValuePattern value = new ValuePattern();
        public AutomationElement(string name, int handle, bool isPassword) {
            Name = name;
            NativeWindowHandle = handle;
            password = isPassword;
        }
        public AutomationElement[] FindAll(TreeScope scope, Condition condition) {
            return new[] {FocusFixture.Mode == "control-drift" && FocusFixture.FocusRequests > 0 ? FocusFixture.Other : Child};
        }
        public void SetFocus() { FocusFixture.FocusRequests++; }
        public ValuePattern GetCurrentPattern(object pattern) {
            if (IsPassword) throw new InvalidOperationException("FIXTURE_PASSWORD_PATTERN_ACCESSED");
            return value;
        }
    }
    public static class Automation {
        public static bool Compare(AutomationElement first, AutomationElement second) { return first == second; }
    }
}
namespace R18Ui {
    public static class Native {
        public static bool SetForegroundWindow(IntPtr handle) {
            FocusFixture.ForegroundRequests++;
            return true;
        }
        public static IntPtr GetForegroundWindow() {
            FocusFixture.ForegroundReads++;
            bool other = FocusFixture.Mode == "wrong-window" || FocusFixture.ForegroundReads < 2
                || (FocusFixture.Mode == "foreground-drift" && FocusFixture.ForegroundReads > 2);
            return new IntPtr(other ? 99 : 17);
        }
    }
}
namespace System.Windows.Forms {
    public static class Clipboard {
        public static object GetDataObject() { FocusFixture.ClipboardReads++; return FocusFixture.ClipboardText; }
        public static void SetText(string value) { FocusFixture.ClipboardWrites++; FocusFixture.ClipboardText = value; }
        public static void SetDataObject(object value, bool copy) { FocusFixture.ClipboardText = (string)value; }
        public static void Clear() { FocusFixture.ClipboardText = ""; }
    }
    public static class SendKeys {
        public static void SendWait(string key) {
            if (FocusFixture.ForegroundReads < 2 || FocusFixture.Mode != "delayed") throw new InvalidOperationException("FIXTURE_UNSAFE_KEY");
            FocusFixture.Keys++;
            if (key != "^v") return;
            FocusFixture.Pasted++;
            FocusFixture.Field.GetCurrentPattern(ValuePattern.Pattern).Value = FocusFixture.ClipboardText;
        }
    }
}
'@

foreach($leaf in 'controls.ps1','review-ui.ps1','fault.ps1'){
    $tokens=$null;$errors=$null
    $source=[IO.File]::ReadAllText((Join-Path $RunnerRoot $leaf),[Text.Encoding]::UTF8)
    $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)
    if($errors.Count){throw $errors[0]}
    foreach($fn in $ast.FindAll({param($entry) $entry -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($fn.Extent.Text))
    }
}

[FocusFixture]::Initialize($Mode)
$life=@{active=$true;anchor=@{mainPid=123;handle=17;startedUtc='fixture-start'}}
$config=@{steps=@(@{id='step04-enterprise-plan'})}
$stepProgress=@{phase='batch-actor';readbackFacts=@{}}
function Get-R18Main {[FocusFixture]::Main}
function Get-R18Area($Name,$Main) {if($Name -cne 'fixture-area'){throw 'FIXTURE_AREA'};$Main}
function Assert-R18ActiveCase {
    $workspace=if($Mode -ceq 'workspace-drift' -and [FocusFixture]::FocusRequests){'other-case'}else{'bound-case'}
    $handle=if($Mode -ceq 'main-drift' -and [FocusFixture]::FocusRequests){99}else{17}
    [pscustomobject]@{workspaceId=$workspace;product=@{mainPid=123;handle=$handle;startedUtc='fixture-start'}}
}

Set-R18ReadbackFacts @{unexpected='private fixture text';editFocusMatches='private fixture text'}
$clock=[Diagnostics.Stopwatch]::StartNew()
$result=$null;$fault=$null
try{$result=Set-R18Edit '^actor-input$' 'synthetic-actor' 'fixture-area'}
catch{$fault=Get-R18StepFault $_ 'step04-enterprise-plan'}
[ordered]@{result=$result;fault=$fault;elapsedMs=$clock.ElapsedMilliseconds;
    foregroundRequests=[FocusFixture]::ForegroundRequests;focusRequests=[FocusFixture]::FocusRequests;
    foregroundReads=[FocusFixture]::ForegroundReads;clipboardReads=[FocusFixture]::ClipboardReads;
    clipboardWrites=[FocusFixture]::ClipboardWrites;keys=[FocusFixture]::Keys;pasted=[FocusFixture]::Pasted;
    clipboardRestored=([FocusFixture]::ClipboardText -ceq 'original-clipboard')} | ConvertTo-Json -Depth 8 -Compress
