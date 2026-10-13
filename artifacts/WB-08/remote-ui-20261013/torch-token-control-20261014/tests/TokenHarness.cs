using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Principal;
class WindowsIdentity:IDisposable {
 public SecurityIdentifier User=new SecurityIdentifier("S-1-5-21-101-102-103-1001");
 public static WindowsIdentity GetCurrent(){return new WindowsIdentity();}
 public void Dispose(){}
}
class TokenHarness {
 static IntPtr Job=new IntPtr(42);static int App,Elevated,Closed,FirstError=122;static bool InJob=true,WrongUser,QueryFail,FirstSuccess;
 static readonly List<int> Classes=new List<int>();
 static void Check(bool ok){if(!ok)throw new InvalidOperationException("CHECK");}
 static void Fail(string code){throw new InvalidOperationException(code);}
 static void Close(ref IntPtr token){if(token!=IntPtr.Zero){Closed++;token=IntPtr.Zero;}}
 static int TokenQueryError(){return FirstError;}
 static bool OpenProcessToken(IntPtr process,uint access,out IntPtr token){Check(process==new IntPtr(1)&&access==8);token=new IntPtr(2);return true;}
 static bool IsProcessInJob(IntPtr process,IntPtr job,out bool result){Check(process==new IntPtr(1)&&job==new IntPtr(42));result=InJob;return true;}
 static bool GetTokenInformation(IntPtr token,int kind,IntPtr data,uint size,out uint returned){
  Check(token==new IntPtr(2));Classes.Add(kind);returned=4;if(QueryFail)return false;
  if(kind==29||kind==20){Check(size==4);Marshal.WriteInt32(data,kind==29?App:Elevated);return true;}
  Check(kind==1);var sid=new SecurityIdentifier(WrongUser?"S-1-5-21-101-102-103-1002":"S-1-5-21-101-102-103-1001");returned=(uint)(16+sid.BinaryLength);if(data==IntPtr.Zero)return FirstSuccess;
  Check(size==returned);byte[] bytes=new byte[sid.BinaryLength];sid.GetBinaryForm(bytes,0);IntPtr target=IntPtr.Add(data,16);Marshal.Copy(bytes,0,target,bytes.Length);Marshal.WriteIntPtr(data,target);return true;
 }
 static void Event(string name,params object[] fields){Check(name=="control-token");Check(fields.Length==10);for(int i=0;i<fields.Length;i+=2){Check(fields[i+1] is bool);bool expected=(string)fields[i]!="appContainer"&&(string)fields[i]!="isElevated";Check((bool)fields[i+1]==expected);}}
 /*TOKEN_SOURCE*/
 static int Main(){
  VerifyOrdinaryControlToken(new IntPtr(1));Check(Closed==1);Check(String.Join(",",Classes.ToArray())=="29,20,1,1");
  for(int scenario=0;scenario<7;scenario++){App=scenario==0?1:0;Elevated=scenario==1?1:0;InJob=scenario!=2;WrongUser=scenario==3;QueryFail=scenario==4;FirstError=scenario==5?5:122;FirstSuccess=scenario==6;bool rejected=false;try{VerifyOrdinaryControlToken(new IntPtr(1));}catch(InvalidOperationException){rejected=true;}Check(rejected);Check(Closed==scenario+2);}
  Console.WriteLine("ordinary-child token, same-user, created-Job and failure close mock checks passed");return 0;
 }
}
