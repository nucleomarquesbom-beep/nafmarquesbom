(() => {
  'use strict';
  let rows = [];
  let previewSkippedExistingNumber=0;
  let previewSkippedDuplicateNumber=0;
  const $ = id => document.getElementById(id);
  const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');

  const aliases = {
    numero_socio:['Nº de Sócio','Nº Sócio','Nº Socio','Número Sócio','Numero Socio','numero_socio'],
    nome:['Nome Completo','Nome completo','Nome','nome'],
    nif:['NIF'], data_nascimento:['Data de Nascimento','Data Nascimento','Nascimento'],
    naturalidade:['Naturalidade'], cartao_cidadao:['Cartão de Cidadão','Cartao de Cidadao','Cartão Cidadão','CC'],
    profissao:['Profissão','Profissao'], morada:['Morada Completa','Morada'],
    localidade:['Localidade'], codigo_postal:['Código Postal','Codigo Postal','CódigoPostal'],
    telemovel:['Telemóvel','Telemovel','Telefone'], email:['Email','E-mail'],
    modalidade:['Modalidade'], categoria:['Categoria'],
    associacao_futebol:['Associação Distrital','Associacao Distrital','Associação de Futebol','Associacao Futebol']
  };
  const categorias = {
    Futebol:['C1','C2','C3','C4','C4 Core','C5','C6','C7','Cj','CF1','CF2','CF3','CF4','Observador'],
    Futsal:['C1','C2','C3','C4','C5','C6','C7','Cj','CFF1','CFF2','Observador']
  };

  function textValue(record,key) { return key?String(record[key]??'').trim():''; }
  function findHeader(headers,names) {
    const map=new Map(headers.map(h=>[norm(h),h]));
    return names.map(norm).map(n=>map.get(n)).find(Boolean)||null;
  }
  function canonicalModality(value) {
    const v=norm(value);
    if(v==='futebol') return 'Futebol';
    if(v==='futsal') return 'Futsal';
    return null;
  }
  function canonicalCategory(modality,value) {
    if(!value) return null;
    return categorias[modality]?.find(c=>norm(c)===norm(value))||null;
  }
  function datePT(value) {
    if(value===null||value===undefined||value==='') return null;
    if(value instanceof Date&&!Number.isNaN(value.getTime())) {
      const y=value.getFullYear(),m=value.getMonth()+1,d=value.getDate();
      return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    }
    if(typeof value==='number'&&window.XLSX?.SSF?.parse_date_code) {
      const p=XLSX.SSF.parse_date_code(value);
      if(p?.y&&p?.m&&p?.d) return p.y+'-'+String(p.m).padStart(2,'0')+'-'+String(p.d).padStart(2,'0');
    }
    const s=String(value).trim();
    let y,m,d,match=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if(match) [,y,m,d]=match;
    else {
      match=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
      if(!match) return null;
      [,d,m,y]=match;
    }
    const year=Number(y),month=Number(m),day=Number(d);
    const check=new Date(Date.UTC(year,month-1,day));
    if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day) return null;
    return year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  }
  function setStatus(message) {
    const el=$('admin-excel-socios-status');
    if(el) el.textContent=message;
  }
  function result(message,type='success') {
    const el=$('admin-excel-socios-result');
    if(!el) return;
    el.textContent=message;
    el.className='admin-result '+type;
    el.hidden=false;
  }
  async function loadXlsx() {
    if(window.XLSX) return;
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const timeout=setTimeout(()=>{
        script.remove();
        reject(new Error('O leitor Excel não respondeu em 15 segundos. Verifica a ligação à Internet ou se a rede bloqueia o servidor do leitor Excel.'));
      },15000);
      script.src='https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      script.onload=()=>{clearTimeout(timeout);resolve();};
      script.onerror=()=>{clearTimeout(timeout);reject(new Error('Não foi possível carregar o leitor Excel. A rede poderá estar a bloquear o servidor externo.'));};
      document.head.appendChild(script);
    });
  }
  function renderPreview(validRows,errors) {
    const preview=$('admin-excel-socios-preview');
    if(!preview) return;
    preview.replaceChildren();
    const addLine=(label,values,isError=false)=>{
      const line=document.createElement('div');
      line.className='admin-excel-preview-row'+(isError?' admin-excel-error':'');
      const strong=document.createElement('strong');
      strong.textContent=label;
      line.appendChild(strong);
      values.forEach(value=>{
        const span=document.createElement('span');
        span.textContent=String(value??'');
        line.appendChild(span);
      });
      preview.appendChild(line);
    };
    validRows.slice(0,100).forEach(r=>addLine(r.numero_socio,[r.nome,r.email,r.modalidade+' · '+(r.categoria||'Sem categoria')]));
    errors.slice(0,100).forEach(e=>addLine('ERRO',[e],true));
    if(!validRows.length&&!errors.length) {
      const empty=document.createElement('div');
      empty.className='admin-loading';
      empty.textContent='Não foram encontrados registos no ficheiro.';
      preview.appendChild(empty);
    }
  }

  async function preview() {
    const file=$('admin-socios-excel-file')?.files?.[0];
    if(!file) throw new Error('Seleciona primeiro o ficheiro Excel.');
    rows=[];
    const importButton=$('admin-excel-socios-import');
    if(importButton) importButton.disabled=true;
    setStatus('A carregar o leitor Excel…');
    await loadXlsx();
    setStatus('A ler a primeira folha e a validar os registos…');
    const workbook=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true,raw:true});
    const firstSheet=workbook.SheetNames?.[0];
    if(!firstSheet) throw new Error('O ficheiro não contém folhas de cálculo.');
    const matrix=XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet],{header:1,defval:'',raw:true,blankrows:true});
    if(!matrix.length||!matrix[0]?.length) throw new Error('A primeira folha está vazia.');

    const headers=matrix[0].map(v=>String(v??'').trim());
    const h={};
    for(const key of Object.keys(aliases)) h[key]=findHeader(headers,aliases[key]);
    for(const key of ['numero_socio','nome','email','modalidade']) {
      if(!h[key]) throw new Error('Falta a coluna obrigatória: '+aliases[key][0]+'.');
    }

    const client=window.__NAF_SUPABASE||window.supabaseClient;
    if(!client) throw new Error('Ligação ao Supabase indisponível. Inicia sessão novamente e volta a validar.');
    setStatus('A verificar os números de sócio já existentes…');
    const {data:existingMembers,error:existingError}=await client.rpc('admin_listar_socios');
    if(existingError) throw new Error('Não foi possível consultar os sócios existentes: '+existingError.message);
    const existingNumbers=new Set((existingMembers||[]).map(member=>String(Number(member.numero_socio))).filter(value=>value!=='NaN'));
    const seenNumbers=new Set(),seenEmails=new Set(),errors=[],validRows=[];
    let skippedWithoutEmail=0;
    previewSkippedExistingNumber=0;
    previewSkippedDuplicateNumber=0;
    const dataRows=matrix.slice(1);
    dataRows.forEach((values,index)=>{
      const record={};
      headers.forEach((header,col)=>{record[header]=values[col]??'';});
      if(headers.every(header=>String(record[header]??'').trim()==='')) return;
      const line=index+2;
      const numberText=String(record[h.numero_socio]??'').trim();
      const number=Number(numberText);
      const name=String(record[h.nome]??'').trim();
      const email=String(record[h.email]??'').trim().toLowerCase();
      const phone=textValue(record,h.telemovel);
      // Se o número já existe no site, ignorar a linha inteira sem alterar o registo atual.
      if(/^\\d+$/.test(numberText)&&Number.isSafeInteger(number)&&existingNumbers.has(String(number))) {
        previewSkippedExistingNumber++;
        return;
      }
      // Não importar duas vezes o mesmo número dentro do próprio Excel.
      if(/^\\d+$/.test(numberText)&&Number.isSafeInteger(number)&&seenNumbers.has(String(number))) {
        previewSkippedDuplicateNumber++;
        return;
      }
      // Sem email não é possível criar o utilizador/convite: ignorar apenas esta linha.
      if(!email) { skippedWithoutEmail++; return; }
      const modalidadeFinal=canonicalModality(record[h.modalidade]); // Valor inválido fica em branco.
      const categoryRaw=h.categoria?String(record[h.categoria]??'').trim():'';
      const category=modalidadeFinal?canonicalCategory(modalidadeFinal,categoryRaw):null; // Categoria/modalidade inválidas ficam em branco.
      let error='';
      if(!name) error='Linha '+line+': Nome Completo vazio.';
      else if(!/^\d+$/.test(numberText)||!Number.isSafeInteger(number)||number<=0) error='Linha '+line+': Nº de Sócio inválido.';
      else if(number===9999) error='Linha '+line+': O número 9999 está reservado para o Núcleo e não pode ser importado como sócio.';
      else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error='Linha '+line+': Email inválido.';
      else if(seenEmails.has(email)) error='Linha '+line+': Email '+email+' repetido no ficheiro.';
      const birth=h.data_nascimento?datePT(record[h.data_nascimento]):null;
      if(error) {errors.push(error);return;}
      seenNumbers.add(String(number));
      seenEmails.add(email);
      const text=key=>h[key]?String(record[h[key]]??'').trim()||null:null;
      const nifRaw=text('nif');
      const nif=nifRaw&&/^\d{9}$/.test(nifRaw.replace(/\s/g,''))?nifRaw.replace(/\s/g,''):null;
      const postalRaw=text('codigo_postal');
      const postalMatch=postalRaw&&postalRaw.match(/^(\d{4})-?(\d{3})$/);
      const codigoPostal=postalMatch?postalMatch[1]+'-'+postalMatch[2]:null;
      const ccRaw=text('cartao_cidadao');
      const cc=ccRaw&&/^\d{8}\d[A-Z]{2}\d$/i.test(ccRaw.replace(/[\s-]/g,''))?ccRaw.replace(/[\s-]/g,'').toUpperCase():null;
      validRows.push({
        numero_socio:number,nome:name,email,telemovel:phone,nif,
        data_nascimento:birth,naturalidade:text('naturalidade'),cartao_cidadao:cc,
        profissao:text('profissao'),morada:text('morada'),localidade:text('localidade'),
        codigo_postal:codigoPostal,modalidade:modalidadeFinal,categoria:category,
        associacao_futebol:text('associacao_futebol')
      });
    });

    rows=errors.length?[]:validRows;
    const summary=$('admin-excel-socios-summary');
    if(summary) summary.textContent=dataRows.filter(row=>row.some(v=>String(v??'').trim()!=='')).length+' linhas · '+validRows.length+' novas para importar · '+previewSkippedExistingNumber+' já existentes no site · '+previewSkippedDuplicateNumber+' números repetidos no Excel · '+skippedWithoutEmail+' sem email · '+errors.length+' erros';
    renderPreview(validRows,errors);
    if(importButton) importButton.disabled=rows.length===0||errors.length>0;
    if(errors.length) {
      setStatus('Validação concluída com erros. Corrige as linhas indicadas e volta a validar.');
      throw new Error('Foram encontrados '+errors.length+' erro(s): '+errors.slice(0,8).join(' | ')+(errors.length>8?' | … e mais '+(errors.length-8)+' erro(s).':'')+' A importação não foi iniciada.');
    }
    if(!validRows.length) {
      if(previewSkippedExistingNumber||previewSkippedDuplicateNumber||skippedWithoutEmail) {
        result('Não há novos sócios para criar. Foram ignorados '+previewSkippedExistingNumber+' números que já existem no site, '+previewSkippedDuplicateNumber+' números repetidos no Excel e '+skippedWithoutEmail+' linhas sem email. Os registos existentes não foram alterados.','success');
        setStatus('Validação concluída. Não existem novos registos para importar.');
        return;
      }
      throw new Error('Não foram encontrados sócios para importar.');
    }
    result('Ficheiro validado: '+validRows.length+' novos sócios. Ignorados nesta validação: '+previewSkippedExistingNumber+' números já existentes e '+previewSkippedDuplicateNumber+' números repetidos no Excel.','success');
    setStatus('Validação concluída. Só serão criados os números que ainda não existem no site.');
  }

  async function importRows() {
    if(!rows.length) throw new Error('Valida primeiro o ficheiro Excel.');
    const client=window.__NAF_SUPABASE||window.supabaseClient;
    if(!client) throw new Error('Ligação ao Supabase indisponível. Atualiza a página e inicia sessão novamente.');
    const button=$('admin-excel-socios-import');
    const previewButton=$('admin-socios-excel-preview-btn');
    const batch=[...rows],failedRows=[],failures=[];
    let created=0,skippedExistingEmail=0,skippedExistingNumber=previewSkippedExistingNumber+previewSkippedDuplicateNumber;
    if(button) {button.disabled=true;button.textContent='A importar…';}
    if(previewButton) previewButton.disabled=true;
    const progress=$('admin-excel-socios-progress');
    if(progress) progress.value=0;

    for(let i=0;i<batch.length;i++) {
      const member=batch[i];
      setStatus('A criar o sócio '+(i+1)+' de '+batch.length+': '+member.nome);
      try {
        const {data,error}=await client.functions.invoke('criar-socio',{body:member});
        if(error) throw new Error(data?.error||error.message||'Erro na função criar-socio.');
        if(!data?.success) throw new Error(data?.error||'O servidor não confirmou a criação do sócio.');
        created++;
      } catch(error) {
        let message=String(error?.message||error||'Erro desconhecido na criação do sócio.');
        const response=error?.context;
        if(response) {
          try {
            const copy=typeof response.clone==='function'?response.clone():response;
            const body=typeof copy.json==='function'?await copy.json():null;
            if(body?.error||body?.message) message=String(body.error||body.message);
          } catch {
            try {
              const copy=typeof response.clone==='function'?response.clone():response;
              if(typeof copy.text==='function') {
                const raw=await copy.text();
                if(raw) {
                  try { const body=JSON.parse(raw); message=String(body.error||body.message||raw); }
                  catch { message=raw; }
                }
              }
            } catch {}
          }
        }
        if(/email .*já está associado a um sócio/i.test(message)) {
          skippedExistingEmail++;
        } else if(/número de sócio .*já existe/i.test(message)) {
          skippedExistingNumber++;
        } else {
          failedRows.push(member);
          failures.push(member.numero_socio+' — '+member.nome+': '+message);
          if(/429|rate.?limit|too many requests|limite.*email|limite.*correio/i.test(message)) {
            failedRows.push(...batch.slice(i+1));
            failures[failures.length-1]+=' (limite de envio de convites atingido; restantes linhas mantidas para retomar mais tarde)';
            break;
          }
        }
      }
      if(progress) progress.value=Math.round(((i+1)/batch.length)*100);
    }

    rows=failedRows;
    if(button) {button.disabled=!rows.length;button.textContent=rows.length?'Retomar importação pendente':'Importar sócios';}
    if(previewButton) previewButton.disabled=false;
    if(created) {
      try {await window.loadMembers?.();}
      catch(error) {console.warn('Sócios criados; não foi possível atualizar a lista automaticamente.',error);}
    }
    if(failedRows.length) {
      const rateLimited=failures.some(message=>/limite de envio de convites atingido/i.test(message));
      setStatus(rateLimited?'Importação pausada por limite de envio de convites. As linhas pendentes ficaram guardadas para retomar.':'Importação terminada: '+created+' criados, '+skippedExistingEmail+' ignorados por email e '+skippedExistingNumber+' ignorados por número já existente/repetido. '+failedRows.length+' por resolver.');
      result('Criados: '+created+'. Ignorados por email já registado: '+skippedExistingEmail+'. Ignorados por número já existente/repetido: '+skippedExistingNumber+'. Pendentes/com erro: '+failedRows.length+'. '+(rateLimited?'O Supabase atingiu o limite de envio de convites. Aguarda a reposição do limite antes de retomar. ':'')+failures.slice(0,10).join(' | '),'error');
    } else {
      rows=[];
      const file=$('admin-socios-excel-file');
      if(file) file.value='';
      setStatus('Importação concluída: '+created+' criados, '+skippedExistingEmail+' ignorados por email e '+skippedExistingNumber+' números já existentes/repetidos.');
      result('Importação concluída: '+created+' sócio(s) criado(s); '+skippedExistingEmail+' linha(s) ignorada(s) por email já registado e '+skippedExistingNumber+' por número já existente/repetido. Os dados dos sócios que já existiam não foram alterados.','success');
    }
  }

  function init() {
    const panel=$('admin-socios-excel-panel');
    if(!panel||panel.dataset.excelBound==='1') return;
    panel.dataset.excelBound='1';
    $('admin-socios-excel-file')?.addEventListener('change',event=>{
      rows=[];
      const file=event.target.files?.[0];
      const importButton=$('admin-excel-socios-import');
      if(importButton) importButton.disabled=true;
      const summary=$('admin-excel-socios-summary');
      if(summary) summary.textContent='';
      $('admin-excel-socios-preview')?.replaceChildren();
      const resultBox=$('admin-excel-socios-result');
      if(resultBox) resultBox.hidden=true;
      if($('admin-excel-socios-progress')) $('admin-excel-socios-progress').value=0;
      setStatus(file?'Ficheiro selecionado: '+file.name+'. Clica em «Validar Excel».':'A aguardar ficheiro.');
    });
    $('admin-socios-excel-preview-btn')?.addEventListener('click',()=>{
      preview().catch(error=>{
        setStatus('Não foi possível validar o ficheiro.');
        result(error?.message||String(error),'error');
      });
    });
    $('admin-excel-socios-import')?.addEventListener('click',()=>{
      importRows().catch(error=>{
        setStatus('Não foi possível iniciar a importação.');
        result(error?.message||String(error),'error');
      });
    });
  }
  window.bindAdminSociosExcel=init;
  init();
})();