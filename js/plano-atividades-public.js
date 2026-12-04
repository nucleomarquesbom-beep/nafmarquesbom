import { supabase } from './supabase-client.js';
(() => {
  const root=document.getElementById('plano-atividades-dinamico');
  if(!root)return;
  const months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const short=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=value=>String(value).split('-').reverse().join('/');
  function render(rows) {
    if(!rows.length){root.innerHTML='<p class="timeline-subtitulo">Ainda não existem atividades publicadas.</p>';return;}
    const grouped=new Map();
    rows.forEach(row=>{const d=new Date(row.data_evento+'T12:00:00');const key=row.mes||months[d.getMonth()];if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(row);});
    const order=[...grouped.keys()].sort((a,b)=>{
      const ai=months.findIndex(m=>m.toLocaleLowerCase('pt-PT')===a.toLocaleLowerCase('pt-PT'));
      const bi=months.findIndex(m=>m.toLocaleLowerCase('pt-PT')===b.toLocaleLowerCase('pt-PT'));
      if(ai>=0&&bi>=0)return ai-bi;
      return new Date(grouped.get(a)[0].data_evento)-new Date(grouped.get(b)[0].data_evento);
    });
    root.innerHTML='<div class="timeline"><div class="linha"></div>'+order.map((month)=>{const index=months.findIndex(m=>m.toLocaleLowerCase('pt-PT')===month.toLocaleLowerCase('pt-PT'));const abbr=index>=0?short[index]:month.slice(0,3).toUpperCase();return '<div class="mes"><div class="circulo">'+esc(abbr)+'</div><div class="card-evento"><h3>'+esc(month)+'</h3><ul>'+grouped.get(month).map(row=>'<li class="plano-evento"><span class="plano-evento-data">'+fmt(row.data_evento)+'</span><strong>'+esc(row.nome_evento)+'</strong>'+(row.local?'<span class="plano-evento-local">'+esc(row.local)+'</span>':'')+(row.link_fotografias?'<a class="plano-fotos-link" href="'+esc(row.link_fotografias)+'" target="_blank" rel="noopener noreferrer">Ver fotografias</a>':'')+'</li>').join('')+'</ul></div></div>';}).join('')+'</div>';
    const items=[...root.querySelectorAll('.timeline .mes')];
    const current=new Date();const currentName=months[current.getMonth()];
    const initial=items.find(el=>el.querySelector('h3')?.textContent===currentName)||items[0];
    const activate=el=>{items.forEach(item=>item.classList.remove('active'));el?.classList.add('active');};
    activate(initial);items.forEach(el=>{el.addEventListener('mouseenter',()=>activate(el));el.addEventListener('click',()=>activate(el));});
    root.querySelector('.timeline')?.addEventListener('mouseleave',()=>activate(initial));
  }
  async function load() {
    try {
      const {data,error}=await supabase.from('plano_atividades').select('mes,data_evento,nome_evento,local,link_fotografias').order('data_evento',{ascending:true}).order('ordem',{ascending:true});
      if(error)throw error;
      render(data||[]);
    } catch(error) {
      console.error('Plano de Atividades:',error);
      root.innerHTML='<p class="timeline-subtitulo">Não foi possível carregar o Plano de Atividades neste momento.</p>';
    }
  }
  load();
})();