using System;
using System.Collections.Generic;
using System.IO;
class IntegrityHarness {
 static string Install="C:\\fixed-unused";static int WrongSize=-1,WrongHash=-1,ReadIndex;
 class FakeStream {public long Length;public string Hash;}
 static string Canonical(string path){return path;}
 static void Fail(string code){throw new InvalidOperationException(code);}
 static FakeStream PinFile(string path){int i=ReadIndex++;if(path!=Path.Combine(Install,ControlFiles[i,0].Replace('/','\\')))throw new InvalidOperationException();return new FakeStream{Length=Convert.ToInt64(ControlFiles[i,2])+(i==WrongSize?1:0),Hash=i==WrongHash?"BAD":ControlFiles[i,1]};}
 static string Digest(FakeStream stream){return stream.Hash;}
 /*INTEGRITY_SOURCE*/
 static int Main(){
  if(ControlFiles.GetLength(0)!=16)throw new InvalidOperationException();VerifyControlBindings();if(ReadIndex!=16)throw new InvalidOperationException();
  for(int i=0;i<16;i++)for(int mode=0;mode<2;mode++){ReadIndex=0;WrongSize=mode==0?i:-1;WrongHash=mode==1?i:-1;bool rejected=false;try{VerifyControlBindings();}catch(InvalidOperationException e){rejected=e.Message=="HOST_INTEGRITY";}if(!rejected||ReadIndex!=i+1)throw new InvalidOperationException();}
  Console.WriteLine("16 native fixed identity rows reject every length or SHA mismatch with mocks");return 0;
 }
}
