import {describe,it,expect} from 'vitest';
import {searchBlocks,updateShelf,type BlockChoice,type Shelf} from '../src/components/blockly/blockSearch';

const initial:Shelf={favorites:[],recent:[]};
function choice(type:string,title:string,category:string):BlockChoice{
  return {id:type,title,category,keywords:[type,title,category].join(' ').toLowerCase(),
    description:'',separate:false,state:{type}};
}
const catalog=[choice('num','Number','Math'),choice('print','Print','Output'),
  choice('flow_repeat','Repeat','Control'),choice('change_var','Change variable','Data')];

describe('block search',()=>{
  it('matches multiple terms across names and categories without changing the catalog',()=>{
    expect(searchBlocks(catalog,' OUTput  pri ','All',initial)).toEqual([catalog[1]]);
    expect(searchBlocks(catalog,'unknown','All',initial)).toEqual([]);
    expect(catalog[0].id).toBe('num');
  });
  it('suggests a useful next instruction and respects explicit filters',()=>{
    expect(searchBlocks(catalog,'','All',initial,'set_var')[0].id).toBe('print');
    const pinned=updateShelf(initial,'num','favorite');
    expect(searchBlocks(catalog,'','Favorites',pinned)).toEqual([catalog[0]]);
    expect(updateShelf(pinned,'num','favorite')).toEqual(initial);
  });
  it('keeps twelve unique recent choices, omitting absent pack entries',()=>{
    let shelf=initial;
    for(let n=0;n<20;n++)shelf=updateShelf(shelf,String(n),'insert');
    for(const id of ['print','num','print'])shelf=updateShelf(shelf,id,'insert');
    expect(shelf.recent).toHaveLength(12);
    expect(searchBlocks(catalog,'','Recent',shelf).map(i=>i.id)).toEqual(['print','num']);
    expect(searchBlocks(catalog.slice(1),'','Recent',shelf).map(i=>i.id)).toEqual(['print']);
  });
});
