import type {FeatureModule} from './features';
const modules=import.meta.glob('./modules/*/features.ts',{eager:true,import:'default'}) as Record<string,FeatureModule>;
export function featureModule(id:string){return modules['./modules/'+id+'/features.ts'];}
