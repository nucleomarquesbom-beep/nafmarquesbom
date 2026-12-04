/* NAF Marques Bom — gestão do Plano de Atividades */
(() => {
  'use strict';
  if (window.__NAF_PLANO_ADMIN_LOADED) return;
  window.__NAF_PLANO_ADMIN_LOADED = true;

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const months = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  let sb = null, rows = [], previewRows = [], selectedId = '';

  function message(id, text, type='success') {
    const el=$(id); if(!el)return;
    el.textContent=text; el.className='admin-result '+type; el.hidden=false;
  }
  async function getClient() {
    for(let i=0;i<30;i++) {
      sb=window.__NAF_SUPABASE||window.supabaseClient||null;
      if(sb) return sb;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    throw new Error('A ligação à base de dados ainda não está disponível. Atualiza a página.');
  }
  function parseDate(value) {
    if(value instanceof Date && !isNaN(value)) return value.toISOString().slice(0,10);
    if(typeof value==='number' && Number.isFinite(value)) {
      const d=new Date(Date.UTC(1899,11,30)+Math.round(value)*86400000);
      return d.toISOString().slice(0,10);
    }
    const s=String(value??'').trim();
    if(!s)return '';
    let m=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if(m) return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
    m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if(m)return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
    const d=new Date(s);
    return !isNaN(d)?d.toISOString().slice(0,10):'';
  }
  function validUrl(value) {
    const s=String(value??'').trim();
    if(!s)return '';
    let u; try{u=new URL(s);}catch{throw new Error('O link deve começar por https:// ou http://.');}
    if(!['http:','https:'].includes(u.protocol))throw new Error('O link deve começar por https:// ou http://.');
    return u.href;
  }
  function renderPreview() {
    const box=$('plano-excel-preview'); if(!box)return;
    box.innerHTML=previewRows.length?previewRows.map((r,i)=>'<div class="admin-excel-preview-row"><strong>'+esc(r.mes)+'</strong><span>'+esc(r.data_evento)+'</span><span>'+esc(r.nome_evento)+'</span><span>'+esc(r.local||'—')+'</span></div>').join(''):'';
    if($('plano-excel-summary'))$('plano-excel-summary').textContent=previewRows.length+' atividade(s) prontas para importar.';
  }
  async function loadXLSX() {
    if(window.XLSX)return;
    await new Promise((resolve,reject)=>{
      const s=document.createElement('script');
      s.src='https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      s.onload=resolve; s.onerror=()=>reject(new Error('Não foi possível carregar o leitor de Excel.'));
      document.head.appendChild(s);
    });
  }
  async function validateExcel() {
    const file=$('plano-excel-file')?.files?.[0];
    if(!file)throw new Error('Seleciona o ficheiro Excel.');
    await loadXLSX();
    const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
    const sheet=wb.Sheets[wb.SheetNames[0]];
    const data=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true});
    if(!data.length)throw new Error('A primeira folha está vazia.');
    const first=data[0].map(v=>String(v??'').trim().toLowerCase());
    const hasHeader=first.some(v=>/m[eê]s|data|evento|atividade|local/.test(v));
    const source=hasHeader?data.slice(1):data;
    const errors=[], seen=new Set(), clean=[];
    source.forEach((r,i)=>{
      const line=i+(hasHeader?2:1);
      if(!r||r.every(v=>String(v??'').trim()===''))return;
      const mes=String(r[0]??'').trim();
      const dataEvento=parseDate(r[1]);
      const nome=String(r[2]??'').trim();
      const local=String(r[3]??'').trim();
      if(!mes){errors.push('Linha '+line+': mês em falta.');return;}
      if(!dataEvento){errors.push('Linha '+line+': data inválida (usa DD/MM/AAAA ou AAAA-MM-DD).');return;}
      if(!nome){errors.push('Linha '+line+': nome do evento em falta.');return;}
      const date=new Date(dataEvento+'T12:00:00');
      if(date.getMonth()<0||date.getMonth()>11){errors.push('Linha '+line+': data inválida.');return;}
      const key=dataEvento+'|'+nome.toLocaleLowerCase('pt-PT');
      if(seen.has(key)){errors.push('Linha '+line+': atividade repetida no ficheiro.');return;}
      seen.add(key);
      clean.push({mes,data_evento:dataEvento,nome_evento:nome,local});
    });
    if(errors.length) {
      previewRows=[]; $('plano-excel-import-btn').disabled=true;
      $('plano-excel-preview').innerHTML=errors.map(e=>'<div class="admin-excel-preview-row admin-excel-error">'+esc(e)+'</div>').join('');
      $('plano-excel-summary').textContent=errors.length+' erro(s); importação não iniciada.';
      throw new Error('Corrige os erros indicados no Excel e valida novamente.');
    }
    if(!clean.length)throw new Error('Não foram encontradas atividades válidas.');
    previewRows=clean; renderPreview(); $('plano-excel-import-btn').disabled=false;
    message('plano-excel-result','Validação concluída. Foram encontradas '+clean.length+' atividades.','success');
  }
  async function importExcel() {
    if(!previewRows.length)throw new Error('Valida primeiro o ficheiro Excel.');
    const {data:existing,error}=await sb.from('plano_atividades').select('id,mes,data_evento,nome_evento,local,link_fotografias');
    if(error)throw error;
    const byKey=new Map((existing||[]).map(r=>[r.data_evento+'|'+String(r.nome_evento).toLocaleLowerCase('pt-PT'),r]));
    let created=0,updated=0;
    for(const row of previewRows) {
      const key=row.data_evento+'|'+row.nome_evento.toLocaleLowerCase('pt-PT');
      const old=byKey.get(key);
      if(old) {
        const {error:e}=await sb.from('plano_atividades').update({mes:row.mes,data_evento:row.data_evento,nome_evento:row.nome_evento,local:row.local,updated_at:new Date().toISOString()}).eq('id',old.id);
        if(e)throw e; updated++;
      } else {
        const {error:e}=await sb.from('plano_atividades').insert(row);
        if(e)throw e; created++;
      }
    }
    previewRows=[]; $('plano-excel-import-btn').disabled=true; $('plano-excel-file').value='';
    message('plano-excel-result','Importação concluída: '+created+' novas atividades e '+updated+' atualizadas. Os links de fotografias existentes foram preservados.','success');
    await loadActivities();
  }
  function renderList() {
    const box=$('plano-atividades-list');
    if(box)box.innerHTML=rows.length?rows.map(r=>'<div class="admin-excel-preview-row"><strong>'+esc(r.mes)+'</strong><span>'+esc(r.data_evento.split('-').reverse().join('/'))+'</span><span>'+esc(r.nome_evento)+'</span><span>'+(r.link_fotografias?'<span class="status-ok">Com fotografias</span>':'<span class="status-off">Sem link</span>')+'</span></div>').join(''):'<div class="admin-loading">Ainda não existem atividades.</div>';
    const select=$('plano-atividade-select'); if(!select)return;
    const previous=select.value;
    select.innerHTML='<option value="">Selecionar atividade…</option>'+rows.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.data_evento.split('-').reverse().join('/')+' — '+r.nome_evento)+'</option>').join('');
    if(rows.some(r=>r.id===previous))select.value=previous;
    loadSelected();
  }
  async function loadActivities() {
    const {data,error}=await sb.from('plano_atividades').select('id,mes,data_evento,nome_evento,local,link_fotografias').order('data_evento',{ascending:true}).order('ordem',{ascending:true});
    if(error)throw error;
    rows=data||[]; renderList();
  }
  function loadSelected() {
    const id=$('plano-atividade-select')?.value||'';
    const row=rows.find(r=>r.id===id);
    selectedId=id;
    if($('plano-fotos-link'))$('plano-fotos-link').value=row?.link_fotografias||'';
    $('plano-fotos-save').disabled=!row;
    $('plano-fotos-open').disabled=!row?.link_fotografias;
  }
  async function savePhotoLink() {
    const row=rows.find(r=>r.id===selectedId);
    if(!row)throw new Error('Seleciona primeiro uma atividade.');
    const link=validUrl($('plano-fotos-link').value);
    const {error}=await sb.from('plano_atividades').update({link_fotografias:link||null,updated_at:new Date().toISOString()}).eq('id',row.id);
    if(error)throw error;
    message('plano-fotos-result',link?'Link das fotografias guardado.':'Link das fotografias removido.','success');
    await loadActivities();
  }
  function openPhotoLink() {
    const link=validUrl($('plano-fotos-link').value);
    if(!link)throw new Error('Esta atividade ainda não tem link de fotografias.');
    window.open(link,'_blank','noopener,noreferrer');
  }
  async function init() {
    if(!$('panel-plano-atividades')||$('panel-plano-atividades').dataset.nafReady==='1')return;
    $('panel-plano-atividades').dataset.nafReady='1';
    try {
      await getClient(); await loadActivities();
      $('plano-excel-preview-btn')?.addEventListener('click',()=>validateExcel().catch(e=>message('plano-excel-result',e.message,'error')));
      $('plano-excel-import-btn')?.addEventListener('click',()=>importExcel().catch(e=>message('plano-excel-result',e.message,'error')));
      $('plano-atividade-select')?.addEventListener('change',loadSelected);
      $('plano-fotos-save')?.addEventListener('click',()=>savePhotoLink().catch(e=>message('plano-fotos-result',e.message,'error')));
      $('plano-fotos-open')?.addEventListener('click',()=>{try{openPhotoLink();}catch(e){message('plano-fotos-result',e.message,'error');}});
    } catch(e) { message('plano-excel-result',e.message,'error'); }
  }
  window.NAF_PLANO_ATIVIDADES_INIT=init;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{if(!$('panel-plano-atividades')?.hidden)init();});
  else if(!$('panel-plano-atividades')?.hidden)init();
})();