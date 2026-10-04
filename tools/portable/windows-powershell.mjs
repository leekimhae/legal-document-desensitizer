/** powershell.exe must discover its own Windows PowerShell modules, rather than
 * inherit incompatible PowerShell 7 module manifests through a Node parent. */
export function windowsPowerShellEnvironment(inherited = process.env) {
  return Object.fromEntries(Object.entries(inherited)
    .filter(([key]) => key.toLowerCase() !== 'psmodulepath'));
}
