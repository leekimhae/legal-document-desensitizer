using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.Versioning;

// Run only the production host's read-only tree verifier. Use its declared
// CLR target, as the CLR would when launching that executable as the entry point.
public class PaddleRuntimePathProbe {
    public static int Main(string[] args) {
        var host = Assembly.LoadFrom(args[0]);
        var target = (TargetFrameworkAttribute)Attribute.GetCustomAttribute(host, typeof(TargetFrameworkAttribute));
        var setup = new AppDomainSetup {
            ApplicationBase = AppDomain.CurrentDomain.BaseDirectory,
            ConfigurationFile = args[0] + ".config",
            TargetFrameworkName = target == null ? ".NETFramework,Version=v4.0" : target.FrameworkName
        };
        var domain = AppDomain.CreateDomain("PaddleHost", null, setup);
        domain.SetData("input", args);
        domain.DoCallBack(Verify);
        Console.WriteLine(domain.GetData("result"));
        return 0;
    }

    static void Verify() {
        var args = (string[])AppDomain.CurrentDomain.GetData("input");
        var host = Assembly.LoadFrom(args[0]).EntryPoint.DeclaringType;
        var flags = BindingFlags.NonPublic | BindingFlags.Static;
        host.GetField("Install", flags).SetValue(null, args[1]);
        var files = new[] {new Dictionary<string, object> {
            {"path", args[2]}, {"bytes", 4}, {"sha256", args[3]}
        }};
        try {
            host.GetMethod("VerifyTree", flags).Invoke(null, new object[] {args[1], files});
            AppDomain.CurrentDomain.SetData("result", "verified");
        } catch (TargetInvocationException error) {
            var cause = error.InnerException;
            AppDomain.CurrentDomain.SetData("result", cause.GetType().Name + ": " + cause.Message);
        }
    }
}
