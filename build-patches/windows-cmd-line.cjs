// The cmd.exe command line for Windows .cmd/.bat shims (runtime-connection
// "Windows command shims can be used as the CLI"; design.md of
// cli-environment-and-discovery, Decision 9). build.js injects quoteCmdLine
// into the patched SDK with toString(), so the function is self-contained.
//
// Ported from cross-spawn 7.1.1 lib/util/escape.js (escapeBatchCommand,
// escapeBatchArgument). The MIT License (MIT), Copyright (c) 2018 Made With
// MOXY Lda <hello@moxy.studio>. Batch files re-parse their arguments (%*,
// "%~1") after ^ escapes are consumed, so the line relies on double quotes,
// which keep meta characters literal in both parses (the BatBadBut approach,
// CVE-2024-24576). Run as: cmd.exe /d /e:on /v:off /s /c "<line>", with
// windowsVerbatimArguments.

function quoteCmdLine(file, args) {
  // cmd.exe treats CR and LF as command separators and can't escape them.
  const noLineBreaks = (s) => {
    if (/[\r\n]/.test(s)) {
      throw new TypeError('The command and its arguments cannot contain line breaks when executed through cmd.exe');
    }
    return s;
  };
  // %VAR% expands even inside quotes; %%cd:~,% (an empty substring of %cd%) interrupts it. Needs /e:on.
  const percent = (s) => s.replace(/%/g, '%%cd:~,%');
  // Microsoft C runtime rules: backslashes count only before a " or the closing quote; " becomes "".
  const quote = (s) => {
    let quoted = '"';
    let backslashes = 0;
    for (const char of s) {
      if (char === '\\') {
        backslashes += 1;
        continue;
      }
      quoted += char === '"' ? '\\'.repeat(backslashes * 2) + '""' : '\\'.repeat(backslashes) + char;
      backslashes = 0;
    }
    return quoted + '\\'.repeat(backslashes * 2) + '"';
  };
  // Windows file names can't contain double quotes.
  const command = '"' + percent(noLineBreaks(String(file))) + '"';
  const quotedArgs = args.map((arg) => percent(quote(noLineBreaks(String(arg)))));
  return '"' + [command].concat(quotedArgs).join(' ') + '"';
}

module.exports = { quoteCmdLine };
