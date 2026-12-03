#include <crt_externs.h>
#include <err.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static char *concat(const char *left, const char *right) {
    char *result;
    if (asprintf(&result, "%s%s", left, right) < 0) err(1, "asprintf");
    return result;
}

static char *setting(const char *key, const char *fallback) {
    const char *value = getenv(key);
    if (value == NULL && fallback == NULL) errx(1, "missing %s", key);
    if ((value == NULL || *value == '\0') && fallback != NULL) value = fallback;
    char *result;
    if (asprintf(&result, "%s=%s", key, value) < 0) err(1, "asprintf");
    return result;
}

int main(void) {
    uint32_t size = 0;
    _NSGetExecutablePath(NULL, &size);
    if (size == 0) errx(1, "cannot locate launcher");
    char *raw = malloc(size);
    if (raw == NULL || _NSGetExecutablePath(raw, &size) != 0) errx(1, "cannot locate launcher");
    char *contents = realpath(raw, NULL);
    if (contents == NULL) err(1, "realpath");
    free(raw);
    // The executable always lives at <bundle>/Contents/MacOS/<name>.
    for (int i = 0; i < 2; i++) {
        char *slash = strrchr(contents, '/');
        if (slash == NULL) errx(1, "invalid launcher layout");
        *slash = '\0';
    }
    char *app = concat(contents, "/Resources/app");
    char *electron = concat(contents, "/Frameworks/Electron.app/Contents/MacOS/Electron");
    char *clean[] = {
        setting("HOME", NULL), setting("USER", ""), setting("LOGNAME", ""),
        "PATH=/usr/bin:/bin:/usr/sbin:/sbin", setting("LANG", "en_US.UTF-8"), setting("TMPDIR", "/tmp"),
        "PYTHONNOUSERSITE=1", "PYTHONDONTWRITEBYTECODE=1", "CASE_REDACTOR_PORTABLE=1", NULL
    };
    if (chdir(app) != 0) err(1, "chdir");
    *_NSGetEnviron() = clean;
    char *args[] = { electron, app, NULL };
    execv(electron, args);
    err(1, "execv");
}
