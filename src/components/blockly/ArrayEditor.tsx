import {useEffect, useMemo, useRef, useState} from 'react';
import type {Block} from 'blockly';
import {readRows, renderRows, type Row} from '../../languages/nestedArray';
import {regByType} from './customBlocks';
import './ArrayEditor.css';

function inspect(text: string, id: string, name: string, binding: string) {
  try {
    const data = readRows(text);
    const rows: {path: number[], values: Row}[] = [];
    function visit(values: Row, path: number[]) {
      if (path.length === data.depth - 1) rows.push({path, values});
      else values.forEach((v,i) => { if (Array.isArray(v)) visit(v, [...path,i]); });
    }
    visit(data.row, []);
    try {
      return {data, rows, preview: renderRows(id,name,text,binding)};
    } catch (e) {
      return {data, rows, error: String(e)};
    }
  } catch (e) {
    return {error: String(e)};
  }
}

export function ArrayEditor({block, close, current}: {block: Block, close: () => void, current: () => boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original] = useState<string>(() => block.getFieldValue('items'));
  const [text,setText] = useState(original);
  const [page,setPage] = useState(0);
  const [offset,setOffset] = useState(0);
  const [conflict,setConflict] = useState(false);
  const [invalid,setInvalid] = useState<{index:number, value:string}>();
  const pack = regByType(block.type)!.pack;
  const name = block.getFieldValue('name');
  const binding = block.getFieldValue('binding') || 'let';
  const result = useMemo(() => inspect(text,pack.id,name,binding), [text,pack.id,name,binding]);
  const {data,rows,error,preview} = result;
  const row = rows?.[page];
  const base = pack.indexBase ?? 0;
  const address = (path:number[]) => path.reduce<string>((a,i) => pack.id==='r'
    ? a+'[['+(i+base)+']]' : (pack.idx ?? '{a}[{b}]').replace('{a}',a).replace('{b}',String(i+base)),name);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function change(index:number,value:string) {
    if (!/^-?\d+$/.test(value) || Number(value)<-2147483648 || Number(value)>2147483647) {
      setInvalid({index,value});
      return;
    }
    setInvalid(undefined);
    const next = JSON.parse(text) as Row;
    const target = row!.path.reduce<Row>((parent,i) => parent[i] as Row,next);
    target[index] = Number(value);
    setText(JSON.stringify(next));
  }
  function save() {
    if (!current() || block.getFieldValue('items') !== original) return setConflict(true);
    if (!data || error || invalid) return;
    if (text !== original) block.setFieldValue(JSON.stringify(data.row),'items');
    close();
  }
  return <dialog ref={dialog} className="array-editor" aria-label="Edit nested array"
    onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <h2>Edit {name}</h2>
    <p>Each index selects one level, starting at {base}. Edit a cell or change the brackets below to add rows and dimensions.</p>
    {row && rows && <section>
      <div>
        <button disabled={!!invalid || !page} onClick={()=>{setPage(page-1);setOffset(0);}}>Previous row</button>
        <strong>{address(row.path)} · {page+1} / {rows.length}</strong>
        <button disabled={!!invalid || page+1>=rows.length} onClick={()=>{setPage(page+1);setOffset(0);}}>Next row</button>
      </div>
      <fieldset>
        {row.values.slice(offset,offset+8).map((v,j)=>{
          const i = offset+j;
          return <label key={i}>{address([...row.path,i])}
            <input type="text" disabled={!!invalid && invalid.index!==i} aria-invalid={invalid?.index===i}
              value={invalid?.index===i ? invalid.value : String(v)} onChange={e=>change(i,e.target.value)}/>
          </label>;
        })}
        {!row.values.length && 'Empty row'}
      </fieldset>
      {row.values.length>8 && <div>
        <button disabled={!!invalid || !offset} onClick={()=>setOffset(offset-8)}>Previous cells</button>
        <button disabled={!!invalid || offset+8>=row.values.length} onClick={()=>setOffset(offset+8)}>Next cells</button>
      </div>}
    </section>}
    <label>Array data<textarea rows={3} spellCheck={false} value={text} disabled={!!invalid}
      onChange={e=>{setText(e.target.value);setPage(0);setOffset(0);}}/></label>
    {invalid || conflict || error ? <p role="alert">{conflict ? 'Block changed. Reopen the editor.' :
      invalid ? 'Enter a signed 32-bit integer.' : error}</p> :
      <pre>{preview && preview.length>800 ? preview.slice(0,800)+'…' : preview}</pre>}
    <footer><button onClick={close}>Cancel</button>
      <button disabled={!!(invalid || conflict || error)} onClick={save}>Apply changes</button></footer>
  </dialog>;
}
