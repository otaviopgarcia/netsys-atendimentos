import { supabaseUrl, supabasePublishableKey } from './config.js?v=supabase';
import { connect, demoData, demoUser, saoPauloDate } from './data.js?v=agenda-conclusoes';

const $ = (id) => document.getElementById(id);
const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const longDateFormatter = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'full', timeZone: 'UTC',
});
const byName = new Intl.Collator('pt-BR', { sensitivity: 'base' });
const editor = $('editor');
const form = $('editor-form');
const fields = form.elements;
const accessError = $('access-error');
const agendaDate = $('agenda-date');
let store;
let user;
let clients = [];
let taskPerformers = [];
let view = 'atendimentos';
let selectedClient = null;
let editingId = null;
let loadVersion = 0;
let sessionVersion = 0;

function shortDate(date) {
  return date.split('-').reverse().join('/');
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function button(label, className, onClick) {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function initials(name) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function showAccess(message, options = {}) {
  user = null;
  clients = [];
  taskPerformers = [];
  selectedClient = null;
  editingId = null;
  loadVersion++;
  if (editor.open) editor.close();
  form.reset();
  fields.client_id.replaceChildren();
  fields.attendance_performed_by.replaceChildren();
  fields.task_performed_by.replaceChildren();
  for (const id of ['daily-records', 'task-records', 'completed-tasks', 'client-history', 'client-results', 'account-name', 'account-mark']) {
    $(id).replaceChildren();
  }
  $('heading').textContent = 'Atendimentos';
  $('client-search').value = '';
  $('workspace').hidden = true;
  $('access').hidden = false;
  $('access-description').textContent = message;
  $('login-form').hidden = !options.login;
  $('leave-access').hidden = !options.signOut;
  $('demo-entry').hidden = !options.demo;
  accessError.textContent = '';
}

function showWorkspace(member, demo = false) {
  user = member;
  $('access').hidden = true;
  $('workspace').hidden = false;
  $('account-name').textContent = member.name;
  $('account-mark').textContent = initials(member.name);
  $('demo-note').hidden = !demo;
  agendaDate.value = saoPauloDate();
  $('client-search').value = '';
  navigate('atendimentos');
}

async function applySession(session) {
  const version = ++sessionVersion;
  if (!session) {
    showAccess('Entre com a conta da equipe de suporte.', { login: true });
    return;
  }
  if (user?.id === session.user.id) return;
  showAccess('Verificando seu acesso à equipe…');
  try {
    const member = await store.member(session.user.id);
    if (version !== sessionVersion) return;
    if (member) showWorkspace(member);
    else showAccess('Sua conta ainda precisa ser liberada pela NETSYS.', { signOut: true });
  } catch {
    if (version === sessionVersion) {
      showAccess('Não foi possível verificar o acesso à equipe.', { login: true, signOut: true });
    }
  }
}

async function signOut() {
  if (!store.auth) {
    showAccess('Explore a agenda e o histórico com dados de exemplo.', { demo: true });
    return;
  }
  const { error } = await store.auth.signOut({ scope: 'local' });
  if (error) {
    if (user) showNotice('Não foi possível sair. Tente novamente.');
    else accessError.textContent = 'Não foi possível sair. Tente novamente.';
  }
}

function showNotice(message) {
  const notice = $('notice');
  notice.textContent = message;
  notice.hidden = !message;
}

function navigate(nextView, client = null, focus = false) {
  view = nextView;
  selectedClient = client;
  $('attendance').hidden = view !== 'atendimentos';
  $('agenda').hidden = view !== 'agenda';
  $('clients').hidden = view !== 'clientes';
  $('new-attendance').hidden = view === 'agenda';
  $('new-task').hidden = view !== 'agenda' || !user?.can_manage_agenda;
  $('new-task').disabled = view === 'agenda';
  $('client-list').hidden = Boolean(client);
  $('client-detail').hidden = !client;
  for (const tab of document.querySelectorAll('[data-view]')) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  const [heading, subtitle] = {
    atendimentos: ['Atendimentos', 'Consulte os atendimentos e as tarefas concluídas por dia.'],
    agenda: ['Agenda', 'Consulte as tarefas pendentes do suporte.'],
    clientes: ['Clientes', 'Encontre um cliente para consultar seu histórico.'],
  }[view];
  $('heading').textContent = client?.name ?? heading;
  $('subtitle').textContent = client ? 'Histórico de atendimentos' : subtitle;
  if (focus) $('heading').focus();
  showNotice('');
  void loadView();
}

function shiftDay(amount) {
  const date = new Date(agendaDate.value ? agendaDate.valueAsNumber : Date.parse(saoPauloDate()));
  date.setUTCDate(date.getUTCDate() + amount);
  agendaDate.valueAsNumber = date.getTime();
  void loadView();
}

function clientName(record) {
  return clients.find((client) => client.id === record.client_id)?.name ?? 'Cliente';
}

function renderRecords(target, records, history) {
  const header = element('div', 'record-head');
  header.append(
    element('h2', '', history ? 'Registros' : 'Atendimentos do dia'),
    element('p', '', records.length === 1 ? '1 atendimento' : records.length + ' atendimentos'),
  );
  target.replaceChildren(header);
  if (!records.length) {
    target.append(element('p', 'empty', history ? 'Este cliente ainda não tem atendimentos.' : 'Nenhum atendimento registrado nesta data.'));
    return;
  }
  const list = element('ul', 'record-list');
  const ordered = [...records].sort((first, second) =>
    (second.attendance_date + second.attendance_time).localeCompare(first.attendance_date + first.attendance_time),
  );
  for (const record of ordered) {
    const li = element('li', 'record');
    const clock = record.attendance_time.slice(0, 5);
    const time = element('time', '', history ? shortDate(record.attendance_date) : clock);
    time.dateTime = record.attendance_date + 'T' + clock;
    if (history) time.append(element('span', '', clock));
    const main = element('div', 'record-main');
    if (!history) {
      main.append(button(clientName(record), 'link-button', () => {
        const client = clients.find(({ id }) => id === record.client_id);
        if (client) navigate('clientes', client, true);
      }));
    }
    main.append(
      element('p', 'summary', record.summary),
      element('small', '', 'Atendido por ' + (record.performer?.name ?? record.author?.name ?? 'membro da equipe')),
    );
    const end = element('div', 'record-end');
    const pending = record.status === 'pendente';
    end.append(element('span', pending ? 'status pendente' : 'status resolvido', pending ? 'Pendente' : 'Resolvido'));
    if (record.author_id === user.id) end.append(button('Editar', 'link-button edit-button', () => openAttendance(record)));
    li.append(time, main, end);
    list.append(li);
  }
  target.append(list);
}

function searchable(value) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

function renderClients() {
  const target = $('client-results');
  const query = searchable($('client-search').value);
  const matching = clients.filter((client) => searchable(client.name).includes(query));
  const header = element('div', 'record-head');
  header.append(element('h2', '', 'Clientes cadastrados'), element('p', '', matching.length === 1 ? '1 cliente' : matching.length + ' clientes'));
  target.replaceChildren(header);
  if (!matching.length) {
    target.append(element('p', 'empty', query ? 'Nenhum cliente encontrado.' : 'Nenhum cliente cadastrado.'));
    return;
  }
  const list = element('ul', 'record-list');
  for (const client of matching) {
    const line = element('li', 'client-row');
    const open = button('', '', () => navigate('clientes', client, true));
    const mark = element('span', 'client-mark', initials(client.name));
    mark.setAttribute('aria-hidden', 'true');
    open.append(mark, element('span', '', client.name));
    line.append(open);
    list.append(line);
  }
  target.append(list);
}

function renderTasks(target, tasks, completed = false) {
  const header = element('div', 'record-head');
  header.append(element('h2', '', completed ? 'Tarefas concluídas' : 'Tarefas do suporte'),
    element('p', '', tasks.length === 1 ? '1 tarefa' : tasks.length + ' tarefas'));
  target.replaceChildren(header);
  if (!tasks.length) {
    target.append(element('p', 'empty', 'Nenhuma tarefa na agenda.'));
    return;
  }
  const list = element('ul', 'record-list');
  const ordered = [...tasks].sort((first, second) => (completed
    ? (second.completed_at ?? '').localeCompare(first.completed_at ?? '')
    : first.task_date.localeCompare(second.task_date)
      || (first.task_time ?? '24:00').localeCompare(second.task_time ?? '24:00'))
    || byName.compare(first.title, second.title),
  );
  const currentDate = saoPauloDate();
  for (const task of ordered) {
    const li = element('li', 'record');
    const time = element('time', '', shortDate(task.task_date));
    time.dateTime = task.task_date;
    if (completed && task.completed_at) {
      time.textContent = timeFormatter.format(new Date(task.completed_at));
      time.dateTime = task.completed_at;
    } else if (completed) {
      time.append(element('span', '', 'Data prevista'));
    } else if (task.task_time) {
      const clock = task.task_time.slice(0, 5);
      time.dateTime += 'T' + clock;
      time.append(element('span', '', clock));
    }
    const main = element('div', 'record-main');
    main.append(element('strong', '', task.title));
    if (task.description) main.append(element('p', 'summary', task.description));
    if (task.performer?.name) main.append(element('small', '', 'Feita por ' + task.performer.name));
    const status = completed ? 'Concluída' : task.task_date < currentDate ? 'Atrasada' : 'Pendente';
    const end = element('div', 'record-end');
    end.append(element('span', completed ? 'status resolvido' : 'status pendente', status));
    if (user.can_manage_agenda) end.append(button('Editar', 'link-button edit-button', () => openTask(task)));
    li.append(time, main, end);
    list.append(li);
  }
  target.append(list);
}

async function loadView() {
  if (!user) return;
  const version = ++loadVersion;
  const history = view === 'clientes' && selectedClient;
  const isAttendance = view === 'atendimentos';
  const isAgenda = view === 'agenda';
  const target = isAgenda ? $('task-records') : isAttendance ? $('daily-records') : history ? $('client-history') : $('client-results');
  const date = agendaDate.value;
  if (isAttendance) $('completed-tasks').hidden = true;
  if (isAttendance && !date) {
    $('long-date').textContent = '';
    target.replaceChildren(element('p', 'empty', 'Selecione uma data.'));
    return;
  }
  if (isAttendance) $('long-date').textContent = longDateFormatter.format(new Date(date + 'T12:00:00Z'));
  target.replaceChildren(element('p', 'empty', 'Carregando…'));
  try {
    if (isAgenda) {
      const [tasks, performers] = await Promise.all([
        store.tasks(),
        user.can_manage_agenda ? store.activeMembers() : [],
      ]);
      if (version !== loadVersion) return;
      taskPerformers = performers;
      $('new-task').disabled = false;
      renderTasks(target, tasks);
      return;
    }
    const [loadedClients, records, completed, performers] = await Promise.all([
      store.clients(),
      isAttendance ? store.records('attendance_date', date) : history ? store.records('client_id', history.id) : [],
      isAttendance ? store.completedTasks(date) : [],
      isAttendance && user.can_manage_agenda ? store.activeMembers() : [],
    ]);
    if (version !== loadVersion) return;
    clients = loadedClients.sort((a, b) => byName.compare(a.name, b.name));
    if (isAttendance) {
      taskPerformers = performers;
      const completedPanel = $('completed-tasks');
      if (completed.length) renderTasks(completedPanel, completed, true);
      completedPanel.hidden = completed.length === 0;
    }
    if (isAttendance || history) renderRecords(target, records, history);
    else renderClients();
  } catch {
    if (version !== loadVersion) return;
    const failure = element('div', 'empty', 'Não foi possível carregar os dados.');
    failure.append(button('Tentar novamente', 'secondary', loadView));
    target.replaceChildren(failure);
  }
}

function openEditor(kind, title) {
  form.reset();
  form.dataset.kind = kind;
  $('editor-title').textContent = title;
  $('editor-error').textContent = '';
  for (const group of ['client', 'attendance', 'task']) {
    $(group + '-fields').hidden = group !== kind;
  }
  for (const control of form.querySelectorAll('input, select, textarea')) {
    control.disabled = control.closest('[hidden]') !== null;
    control.required = !control.disabled && !control.hasAttribute('data-optional');
  }
}

function openClient() {
  openEditor('client', 'Novo cliente');
  editingId = null;
  editor.showModal();
  fields.client_name.focus();
}

function fillMemberOptions(select, members, selectedId = '', selectedName) {
  const options = [];
  if (!select.required) {
    const unrecorded = element('option', '', 'Ainda não informado');
    unrecorded.value = '';
    options.push(unrecorded);
  }
  const choices = [...members];
  if (selectedId && !choices.some(({ id }) => id === selectedId)) {
    choices.push({ id: selectedId, name: selectedName ?? 'Membro da equipe' });
  }
  for (const member of choices.sort((first, second) => byName.compare(first.name, second.name))) {
    const option = element('option', '', member.name);
    option.value = member.id;
    options.push(option);
  }
  select.replaceChildren(...options);
  select.value = selectedId;
}

async function openAttendance(record = null) {
  const trigger = $('new-attendance');
  if (!user || editor.open || trigger.disabled) return;
  const member = user;
  const currentView = view;
  const currentClient = selectedClient;
  trigger.disabled = true;
  let members;
  try {
    const [loadedClients, loadedMembers] = await Promise.all([
      clients.length ? clients : store.clients(),
      store.activeMembers(),
    ]);
    if (user !== member || view !== currentView || selectedClient !== currentClient) return;
    clients = [...loadedClients].sort((first, second) => byName.compare(first.name, second.name));
    members = loadedMembers;
  } catch {
    if (user === member && view === currentView) showNotice('Não foi possível carregar os clientes e a equipe. Tente novamente.');
    return;
  } finally {
    trigger.disabled = false;
  }
  if (!clients.length) {
    openClient();
    $('editor-error').textContent = 'Cadastre o cliente para registrar o atendimento.';
    return;
  }
  openEditor('attendance', record ? 'Editar atendimento' : 'Novo atendimento');
  editingId = record?.id ?? null;
  const placeholder = element('option', '', 'Selecione o cliente');
  placeholder.value = '';
  placeholder.disabled = true;
  fields.client_id.replaceChildren(placeholder);
  for (const client of clients) {
    const option = element('option', '', client.name);
    option.value = client.id;
    fields.client_id.append(option);
  }
  fields.client_id.value = record?.client_id ?? selectedClient?.id ?? '';
  fillMemberOptions(fields.attendance_performed_by, members, record?.performed_by ?? record?.author_id ?? member.id,
    record?.performer?.name ?? record?.author?.name ?? member.name);
  fields.attendance_date.value = record?.attendance_date ?? (view === 'atendimentos' ? agendaDate.value || saoPauloDate() : saoPauloDate());
  fields.attendance_time.value = record?.attendance_time.slice(0, 5) ?? timeFormatter.format(new Date());
  fields.summary.value = record?.summary ?? '';
  fields.status.value = record?.status ?? 'resolvido';
  editor.showModal();
  if (fields.client_id.value) fields.summary.focus();
  else fields.client_id.focus();
}

function openTask(task = null) {
  if (!user?.can_manage_agenda) return;
  openEditor('task', task ? 'Editar tarefa' : 'Nova tarefa');
  editingId = task?.id ?? null;
  const date = saoPauloDate();
  fields.task_date.min = task?.task_date && task.task_date < date ? task.task_date : date;
  fields.task_date.value = task?.task_date ?? date;
  fields.task_time.value = task?.task_time?.slice(0, 5) ?? '';
  fields.task_title.value = task?.title ?? '';
  fields.task_description.value = task?.description ?? '';
  fillMemberOptions(fields.task_performed_by, taskPerformers, task?.performed_by ?? '', task?.performer?.name);
  fields.task_status.value = task?.status ?? 'pendente';
  editor.showModal();
  fields.task_title.focus();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!user) return;
  const memberId = user.id;
  const isClient = form.dataset.kind === 'client';
  const isTask = form.dataset.kind === 'task';
  const taskStatus = fields.task_status.value;
  if (isTask && !user.can_manage_agenda) return;
  const name = fields.client_name.value.trim();
  const summary = fields.summary.value.trim();
  const taskTitle = fields.task_title.value.trim();
  const validationError = isClient ? !name && 'Informe o nome da empresa.'
    : isTask ? !taskTitle && 'Informe o título da tarefa.'
    : !summary && 'Informe o resumo do atendimento.';
  if (validationError) {
    $('editor-error').textContent = validationError;
    return;
  }
  const values = {
    client_id: fields.client_id.value,
    performed_by: fields.attendance_performed_by.value,
    attendance_date: fields.attendance_date.value,
    attendance_time: fields.attendance_time.value,
    summary,
    status: fields.status.value,
  };
  const controls = [...form.querySelectorAll('button')];
  controls.forEach((control) => { control.disabled = true; });
  $('editor-error').textContent = '';
  try {
    const client = isClient ? await store.addClient(name) : null;
    if (isTask) {
      await store.saveTask({
        title: taskTitle, task_date: fields.task_date.value, task_time: fields.task_time.value || null,
        performed_by: fields.task_performed_by.value || null,
        description: fields.task_description.value.trim(), status: taskStatus,
      }, editingId);
    } else if (!isClient) {
      await store.saveRecord(values, editingId);
    }
    if (user?.id !== memberId) return;
    editor.close();
    if (client) {
      navigate('clientes', client, true);
    } else if (isTask) {
      void loadView();
    } else {
      if (view === 'atendimentos') agendaDate.value = values.attendance_date;
      if (selectedClient && values.client_id !== selectedClient.id) {
        navigate('clientes', clients.find(({ id }) => id === values.client_id), true);
      } else {
        void loadView();
      }
    }
    let message = 'Atendimento salvo.';
    if (isClient) message = 'Cliente cadastrado.';
    if (isTask) {
      message = taskStatus === 'concluida'
        ? 'Tarefa concluída. Consulte em Atendimentos.'
        : view === 'atendimentos' ? 'Tarefa retornou à Agenda.' : 'Tarefa salva.';
    }
    showNotice(message);
  } catch (error) {
    if (user?.id === memberId) {
      $('editor-error').textContent = error.code === '23505' && isClient
        ? 'Já existe um cliente com esse nome.' : 'Não foi possível salvar. Tente novamente.';
    }
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
});
editor.addEventListener('cancel', (event) => {
  if (form.querySelector('[type=submit]').disabled) event.preventDefault();
});
for (const id of ['close-editor', 'cancel-editor']) $(id).addEventListener('click', () => editor.close());
for (const tab of document.querySelectorAll('[data-view]')) tab.addEventListener('click', () => navigate(tab.dataset.view, null, true));
$('previous-day').addEventListener('click', () => shiftDay(-1));
$('next-day').addEventListener('click', () => shiftDay(1));
$('today').addEventListener('click', () => { agendaDate.value = saoPauloDate(); void loadView(); });
agendaDate.addEventListener('change', loadView);
$('client-search').addEventListener('input', renderClients);
$('back-to-clients').addEventListener('click', () => navigate('clientes', null, true));
$('new-client').addEventListener('click', openClient);
$('new-task').addEventListener('click', () => openTask());
$('new-attendance').addEventListener('click', () => openAttendance());
$('sign-out').addEventListener('click', signOut);
$('leave-access').addEventListener('click', signOut);
$('start-demo').addEventListener('click', () => {
  store = demoData(saoPauloDate());
  showWorkspace(demoUser, true);
});

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const login = event.currentTarget;
  const submit = login.querySelector('button');
  submit.disabled = true;
  accessError.textContent = '';
  try {
    const { error } = await store.auth.signInWithPassword({
      email: login.elements.email.value.trim(), password: login.elements.password.value,
    });
    if (error) throw error;
    login.reset();
  } catch {
    accessError.textContent = 'Não foi possível entrar. Confira seus dados e tente novamente.';
  } finally {
    submit.disabled = false;
  }
});

if (!supabaseUrl && !supabasePublishableKey) {
  showAccess('Explore a agenda e o histórico com dados de exemplo.', { demo: true });
} else {
  showAccess('Conectando ao portal de suporte…');
  try {
    store = await connect(supabaseUrl, supabasePublishableKey);
    store.auth.onAuthStateChange((_event, session) => { setTimeout(() => void applySession(session), 0); });
  } catch {
    showAccess('Não foi possível conectar ao Supabase. Confira a configuração e recarregue a página.');
  }
}
