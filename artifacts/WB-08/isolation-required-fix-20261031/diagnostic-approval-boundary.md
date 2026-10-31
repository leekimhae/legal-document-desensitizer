# Diagnostic approval boundary

The first probe was compiled but never executed. Automatic approval rejected it because its planned reflection call included GrantCodeRoots, which review regarded as potentially changing ACLs. No underlying diagnostic process ran for that rejected action.

Safer alternative: a separate VerificationOnlyProbe invokes only original VerifyRuntime and finally ReleasePins. GrantCodeRoots is not invoked. Original VerifyRuntime (SidecarHost.cs157-163) calls file pin/read/hash and in-memory Target collection only; it does not invoke RuntimeAcl, Acl, Prepare, Main, profile or job functions. It never writes source files, ACLs, journals or profile state. Source and rejected prototype remain preserved.