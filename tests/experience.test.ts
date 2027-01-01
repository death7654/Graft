import {describe,it,expect} from 'vitest';
import {chooseExperience,initial} from '../src/components/layout/Geometry';

describe('workspace experience preferences',()=>{
  it('restores the original display after switching modes repeatedly',()=>{
    const custom={...initial,width:319,split:.62,swapped:true,output:false};
    const beginner=chooseExperience(custom,'Beginner');
    expect(beginner).toMatchObject({display:'blocks',output:true,width:319,split:.62,swapped:true});
    const professional=chooseExperience(beginner,'Professional');
    expect(professional).toMatchObject({display:'code',output:false});
    const intermediate=chooseExperience(professional,'Intermediate');
    expect(intermediate.display).toBe('split');
    expect(chooseExperience(intermediate)).toEqual(custom);
    expect(custom).not.toHaveProperty('experience');
  });
  it('retains changes to panel geometry when restoring a layout',()=>{
    const mode=chooseExperience(initial,'Beginner');
    expect(chooseExperience({...mode,width:480,swapped:true})).toEqual({...initial,width:480,swapped:true});
  });
});
