import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const listar=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?listar(join(dir,e.name)):[join(dir,e.name)]);
const arquivos=[...listar('src'),...listar('scripts'),'knexfile.js'].filter(p=>/\.(?:js|mjs)$/.test(p));
let falhas=0;
for(const p of arquivos){
    const r=spawnSync(process.execPath,['--check',p],{encoding:'utf8'});
    if(r.status!==0){falhas++;console.error(p,r.stderr||r.error);}
}
console.log(arquivos.length+' arquivos verificados; '+falhas+' falhas de sintaxe.');
process.exitCode=falhas?1:0;
