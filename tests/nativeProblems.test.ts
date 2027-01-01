import {describe,expect,it} from 'vitest';
import {nativeFindings,explainIssue} from '../src/services/diagnostics';

describe('native problem locations',()=>{
  it('keeps warnings separate from errors and preserves Windows paths',()=>{
    const lines=[
      'src/main.cpp:3:9: warning: unused variable',
      'C:\\tmp\\stage\\include\\math.hpp(18,7): error C2065: undeclared identifier'
    ];
    const found=nativeFindings(lines.join('\r\n'),'compiler',['src/main.cpp','include/math.hpp']);
    expect(found[0]).toMatchObject({file:'src/main.cpp',line:3,column:9,severity:'warning'});
    expect(found[1]).toMatchObject({file:'include/math.hpp',line:18,column:7,severity:'error',message:lines[1]});
  });
  it('leaves ambiguous absolute paths unresolved',()=>{
    const found=nativeFindings('/stage/sub/shared.h:12: error: unknown variable','compiler',['shared.h','sub/shared.h']);
    expect(found[0].file).toBeUndefined();
    expect(found[0].line).toBe(12);
  });
  it('uses the last traceback frame and Rust source arrows',()=>{
    const py=nativeFindings('  File "main.py", line 1\n  File "data/read.py", line 8\nIndexError: list index out of range','runtime',['main.py','data/read.py']);
    expect(py[0]).toMatchObject({file:'data/read.py',line:8});
    const rust=nativeFindings('error[E0507]: cannot move out of a borrowed value\n --> src/main.rs:7:12','compiler',['src/main.rs']);
    expect(rust[0]).toMatchObject({file:'src/main.rs',line:7,column:12});
    expect(rust[0].advice).toMatch(/ownership/);
  });
  it('distinguishes a linker error from an unknown name',()=>{
    expect(explainIssue('undefined reference to calculate')).toMatch(/linker/i);
    expect(explainIssue('name x is not defined')).toMatch(/scope/);
  });
});
