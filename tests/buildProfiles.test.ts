import {it,expect} from 'vitest';
import {buildArgs,discover,type Folder} from '../src/services/buildProfiles';

const folder:Folder={session:1,path:'/example',partial:false,shell:'/bin/sh',
  files:['app/main.cpp','app/include/math.hpp','app/lib/util.cpp','src/main.rs'],
  tools:[['cmake','/bin/cmake'],['cargo','/bin/cargo']],
  manifests:[
    ['app/CMakeLists.txt','find_package(Threads REQUIRED)\nadd_executable(view main.cpp\n  missing.cpp)\ntarget_include_directories(view PRIVATE include)\ntarget_link_libraries(view PRIVATE Threads::Threads)'],
    ['app/Makefile','CFLAGS=-Iinclude -lm\nall: view\nview: main.cpp lib/util.cpp\n\t@echo hello'],
    ['Cargo.toml','[package]\nname = "demo"\n[dependencies]\nhelper = { path = "missing" }']
  ]};
it('resolves nested include paths and represents both file and library dependencies',()=>{
  const [cmake,make,cargo]=discover(folder);
  expect(cmake.folder).toBe('app');
  expect(cmake.includes).toEqual(['include']);
  expect(cmake.edges).toContainEqual(['view','Threads::Threads']);
  expect(cmake.issues.join()).toContain('missing.cpp');
  expect(cmake.issues.join()).not.toContain('include');
  expect(make.targets).toEqual(['all','view']);
  expect(make.libraries).toEqual(['m']);
  expect(make.issues.join()).toContain('PATH');
  expect(cargo.targets).toEqual(['demo']);
  expect(cargo.issues.join()).toContain('missing/Cargo.toml');
});
it('keeps configure, build and release commands as explicit argument vectors',()=>{
  expect(buildArgs('cmake','Debug','',true)).toEqual(['-S','.','-B','build/graft-debug','-DCMAKE_BUILD_TYPE=Debug']);
  expect(buildArgs('cmake','Release','view')).toEqual(['--build','build/graft-release','--config','Release','--target','view']);
  expect(buildArgs('cargo','Release','demo')).toEqual(['build','--release','--bin','demo']);
  expect(buildArgs('make','Debug','all')).toEqual(['all','CONFIG=Debug']);
});
it('does not expose shell syntax as build target choices',()=>{
  const [profile]=discover({...folder,manifests:[['CMakeLists.txt','add_executable(-flag main.cpp)\nadd_executable($(shell) main.cpp)']]});
  expect(profile.targets).toEqual([]);
});
