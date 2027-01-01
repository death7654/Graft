type Rule=readonly [RegExp,string];
const specific:Record<string,Rule[]>={
  python:[
    [/positional argument|unexpected keyword argument/i,'Compare the call with the function definition. Check the order of positional arguments and the spelling of keyword arguments.'],
    [/unindent|tabs and spaces/i,'Use the same indentation for siblings. Convert the leading whitespace in this group to spaces.']
  ],
  javascript:[
    [/is not a function/i,'Inspect the value before calling it. Check the imported name and whether the module exports it as default or by name.'],
    [/cannot read properties of (undefined|null)/i,'Check which object is missing before reading its property. Look at the previous assignment or the result of the lookup.']
  ],
  typescript:[
    [/TS2322|not assignable to type/i,'Compare the declared type with the supplied value. Check optional properties and whether the value could be undefined.'],
    [/TS2339|property .+ does not exist on type/i,'Check the property name against the declared type. Narrow a union to the appropriate member before accessing its fields.']
  ],
  c:[
    [/implicit declaration of function/i,'Include the header that declares this function before its first use. Check the spelling and parameter types.'],
    [/incompatible pointer/i,'Compare the pointed-to type and number of pointer levels. A value, its address and the address of a pointer have different types.']
  ],
  cpp:[
    [/no matching (member )?function|no viable overloaded/i,'Compare the arguments with each overload. Check references, const qualifiers and the number of parameters.'],
    [/incomplete type|forward declaration/i,'A forward declaration gives a type a name. Include the full definition before using its size or members.'],
    [/multiple definition|already defined in/i,'Check whether a header contains a non-inline definition included by several source files. Keep one definition in a source file.']
  ],
  rust:[
    [/E0382|use of moved value/i,'An earlier operation took ownership. If the function only reads the value, consider passing a reference instead.'],
    [/E0597|does not live long enough/i,'Find where the owner is dropped. A reference cannot be used after the value it points to is gone.'],
    [/E0308/i,'Read the expected and found types. Check the last expression in this block and whether a trailing semicolon changed its return value.']
  ],
  java:[
    [/public.*should be declared in a file/i,'Match the filename to the public class name, including capitalization, followed by .java.'],
    [/non-static .*static context/i,'An instance member needs an object. Check whether the call in main should use an instance of the class.']
  ],
  csharp:[
    [/CS0246/i,'Check the type name, its namespace, the using directives and the project reference that supplies it.'],
    [/CS0029/i,'The assigned value has a different type. Compare both types and choose an explicit conversion only when it preserves the intended value.']
  ],
  r:[
    [/object .+ not found/i,'Check capitalization and where the object was assigned. In value -> name the destination is on the right.'],
    [/subscript out of bounds/i,'Check the dimensions and index. R uses one-based positions for ordinary vector and matrix access.'],
    [/could not find function/i,'Check spelling and whether the required package is available. Use package::function to select an exported function.']
  ],
  ruby:[
    [/undefined method|NoMethodError/i,'Inspect the receiver before the method call. If it is nil, trace the earlier lookup or assignment.'],
    [/unexpected end-of-input|expecting .+end/i,'Match each def, class, do and multiline conditional with its closing end.']
  ],
  lua:[
    [/attempt to (index|call|perform arithmetic on).*nil/i,'Trace where this variable or table key gets its value. A missing key evaluates to nil.'],
    [/expected.*to close/i,'Match each function, if and do with an end. A repeat loop closes with until.']
  ]
};

export function languageHint(language:string,message:string){
  const rules=Object.prototype.hasOwnProperty.call(specific,language)?specific[language]:[];
  return rules.find(([pattern])=>pattern.test(message))?.[1];
}
