# NETSYS · Registro de atendimentos

Portal da equipe de suporte com três menus. **Atendimentos** mostra os registros por dia e permite lançar e editar atendimentos próprios. **Agenda** mostra as tarefas que a chefia programa para o suporte. **Clientes** permite cadastrar empresas e consultar seus históricos. As datas e os horários seguem o fuso de São Paulo.

## Testar com dados fictícios

Na raiz do projeto, rode:

```sh
python3 -m http.server 8000 --directory docs
```

Para testar com dados fictícios, deixe os dois valores de `docs/config.js` vazios na sua cópia local. Abra [http://localhost:8000](http://localhost:8000) e selecione **Abrir demonstração**. A demonstração abre com o perfil de chefia para testar o cadastro e a edição de tarefas. Os registros feitos nesse modo são salvos no navegador. Use dados de teste.

## Conectar ao Supabase

1. No **SQL Editor**, aplique os arquivos de `supabase/` nesta ordem: `schema.sql`, `agenda.sql`, `agenda-executor.sql`, `atendimento-executor.sql`, `agenda-conclusoes.sql` e `login-usuario.sql`. Execute apenas os arquivos ainda não aplicados. Os atendimentos existentes continuam exibindo quem os lançou até que o autor informe quem atendeu.
2. Nas configurações do Auth, mantenha o provedor de e-mail habilitado e desative o cadastro público de novos usuários.
3. Em **Authentication → Users**, crie as contas da equipe com e-mail e senha por um processo interno. Depois registre o ID de cada conta em `team_members` com o nome a exibir no histórico. Use este modelo no SQL Editor, substituindo o UUID e o nome:

   ```sql
   insert into public.team_members (id, auth_user_id, name)
   values (
     '00000000-0000-0000-0000-000000000000',
     '00000000-0000-0000-0000-000000000000',
     'Nome do técnico'
   );
   ```

4. Em `docs/config.js`, configure a URL HTTPS e a chave pública `sb_publishable_...` do projeto. Mantenha senhas e chaves secretas fora dos arquivos da aplicação. Ao conectar o Supabase, os dados da demonstração continuam locais e o portal passa a consultar o banco compartilhado.
5. Para habilitar o acesso pelo nome de usuário, publique `supabase/functions/portal-login/index.ts` como a Edge Function `portal-login`. Desative a verificação de JWT no gateway apenas para essa função, pois o formulário ainda está sem sessão quando a chama. A função autentica a senha pelo Supabase Auth. Em `team_members.login_name`, atribua um nome único em minúsculas ao membro. O campo **Usuário** também aceita o e-mail já cadastrado.
6. Para habilitar o cadastro e a edição de tarefas para a chefia, atualize o cadastro do membro:

   ```sql
   update public.team_members
   set can_manage_agenda = true
   where id = '00000000-0000-0000-0000-000000000000';
   ```

   Substitua o UUID pelo ID da conta escolhida. Os demais membros podem consultar a Agenda. As tarefas pendentes permanecem nela mesmo quando atrasadas. Ao concluir uma tarefa, ela aparece em **Atendimentos → Tarefas concluídas** no dia da conclusão. Para tarefas já concluídas antes da migração, o sistema mostra a data prevista. Se a chefia reabrir uma tarefa, ela retorna à Agenda.
7. Valide com uma conta de chefia, um técnico e uma conta fora da equipe. A chefia pode cadastrar, editar e concluir tarefas, além de alterar **Quem fez**. O técnico pode consultar as tarefas e quem as executou, cadastrar atendimentos e ajustar **Quem atendeu** nos lançamentos que fez. O sistema guarda a autoria do lançamento. A conta fora da equipe e visitantes sem login ficam sem acesso aos registros.

Para retirar um acesso e preservar o histórico, defina `active = false` para o técnico em `team_members`. O banco mantém o nome do autor associado aos registros.

## Publicar o código no GitHub Pages

Envie este projeto para o repositório escolhido pela NETSYS. Em **Settings → Pages**, selecione **Deploy from a branch** e a pasta **/docs** na branch principal. O conteúdo publicado é a interface. Os dados dos clientes ficam no Supabase e dependem das políticas do banco e da conta da equipe.

- [Configuração de publicação no GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [Chaves públicas do Supabase](https://supabase.com/docs/guides/getting-started/api-keys)
- [Políticas de acesso por linha no Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)
