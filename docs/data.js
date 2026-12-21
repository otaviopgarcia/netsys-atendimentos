const localKey = 'netsys-atendimentos-demo-v1';
export const demoUser = { id: 'demo', name: 'Chefia de teste', can_manage_agenda: true };

export function demoData(today) {
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  const members = [demoUser, { id: 'demo-ana', name: 'Ana (teste)' }, { id: 'demo-rafael', name: 'Rafael (teste)' }];
  const clients = [
    { id: 'demo-1', name: 'Comercial Aurora' },
    { id: 'demo-2', name: 'Mercado Horizonte' },
    { id: 'demo-3', name: 'Oficina Estação' },
  ];
  const initialData = {
    clients,
    tasks: [
      { id: 'task-example', title: 'Revisar a fila de suporte', task_date: tomorrow, task_time: '09:00', description: 'Revisar os chamados em aberto com a equipe.', status: 'pendente' },
    ],
    records: [
      { id: 'example-1', client_id: 'demo-1', attendance_date: today, attendance_time: '09:15', summary: 'Orientação para consultar e reenviar os XMLs do mês anterior.', status: 'resolvido', author_id: 'demo' },
      { id: 'example-2', client_id: 'demo-2', attendance_date: today, attendance_time: '10:40', summary: 'Analisado o log de envio ao contador. Pendente retorno do provedor de e-mail.', status: 'pendente', author_id: 'demo' },
      { id: 'example-3', client_id: 'demo-1', attendance_date: today, attendance_time: '14:20', summary: 'Cliente confirmou o recebimento dos arquivos.', status: 'resolvido', author_id: 'demo' },
    ],
  };

  function read() {
    const saved = localStorage.getItem(localKey);
    return saved ? { ...initialData, ...JSON.parse(saved) } : initialData;
  }

  function write(data) {
    localStorage.setItem(localKey, JSON.stringify(data));
  }

  return {
    async clients() { return read().clients; },
    async records(field, value) {
      return read().records
        .filter((record) => record[field] === value)
        .map((record) => ({
          ...record,
          author: members.find((member) => member.id === record.author_id),
          performer: members.find((member) => member.id === record.performed_by),
        }));
    },
    async tasks(since) {
      return read().tasks
        .filter((task) => task.task_date >= since || task.status === 'pendente')
        .map((task) => ({ ...task, performer: members.find((member) => member.id === task.performed_by) }));
    },
    async activeMembers() { return members; },
    async saveTask(values, id) {
      const data = read();
      const tasks = id
        ? data.tasks.map((task) => task.id === id ? { ...task, ...values } : task)
        : [...data.tasks, { ...values, id: crypto.randomUUID() }];
      write({ ...data, tasks });
    },
    async addClient(name) {
      const data = read();
      if (data.clients.some((client) => client.name.toLowerCase() === name.toLowerCase())) {
        throw { code: '23505' };
      }
      const client = { id: crypto.randomUUID(), name };
      write({ ...data, clients: [...data.clients, client] });
      return client;
    },
    async saveRecord(values, id) {
      const data = read();
      const records = id
        ? data.records.map((record) => record.id === id ? { ...record, ...values } : record)
        : [...data.records, { ...values, id: crypto.randomUUID(), author_id: demoUser.id }];
      write({ ...data, records });
    },
  };
}

export async function connect(url, key) {
  if (!key.startsWith('sb_publishable_') || new URL(url).protocol !== 'https:') {
    throw new Error('Informe uma URL HTTPS e a chave pública do projeto Supabase.');
  }
  const { createClient } = await import('./vendor/supabase-2.120.1.js');
  const supabase = createClient(url, key);
  function unwrap({ data, error }) {
    if (error) throw error;
    return data;
  }
  async function allRows(makeQuery) {
    const data = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const page = unwrap(await makeQuery().order('id').range(offset, offset + pageSize - 1));
      data.push(...page);
      if (page.length < pageSize) return data;
    }
  }
  return {
    auth: supabase.auth,
    async member(id) {
      return unwrap(await supabase.from('team_members').select('id,name,can_manage_agenda').eq('id', id).maybeSingle());
    },
    async clients() {
      return allRows(() => supabase.from('clients').select('id,name'));
    },
    async records(field, value) {
      return allRows(() => supabase.from('attendances')
        .select('id,client_id,attendance_date,attendance_time,summary,status,author_id,performed_by,' +
          'author:team_members!attendances_author_id_fkey(name),performer:team_members!attendances_performed_by_fkey(name)')
        .eq(field, value));
    },
    async tasks(since) {
      return allRows(() => supabase.from('agenda_tasks')
        .select('id,title,task_date,task_time,description,status,performed_by,performer:team_members!agenda_tasks_performed_by_fkey(name)')
        .or('task_date.gte.' + since + ',status.eq.pendente'));
    },
    async activeMembers() {
      return allRows(() => supabase.from('team_members').select('id,name').eq('active', true));
    },
    async saveTask(values, id) {
      const tasks = supabase.from('agenda_tasks');
      if (id) {
        unwrap(await tasks.update(values).eq('id', id).select('id').single());
        return;
      }
      unwrap(await tasks.insert(values));
    },
    async addClient(name) {
      return unwrap(await supabase.from('clients').insert({ name }).select('id,name').single());
    },
    async saveRecord(values, id) {
      if (id) {
        unwrap(await supabase.from('attendances').update(values).eq('id', id).select('id').single());
        return;
      }
      unwrap(await supabase.from('attendances').insert(values));
    },
  };
}
