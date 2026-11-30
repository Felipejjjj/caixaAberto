import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TransactionsListPage } from '../src/pages/TransactionsListPage';
import { hojeISO, mesAtual, primeiroDiaDoMesAtual } from '../src/lib/data';
import { formatarCompetencia, formatarData } from '../src/lib/formato';
import { autenticar, stubApi } from './helpers/api';
import { escolherDia } from './helpers/campos';

const LISTAGEM = {
  '/categorias': { body: { dados: [{ id: '1', nome: 'Mensalidade' }] } },
  '/lancamentos': {
    body: {
      dados: [
        {
          id: '11',
          data: '2026-09-05',
          descricao: 'Mensalidades do mês corrente',
          categoria: { id: '1', nome: 'Mensalidade' },
          valor: '1310.00',
          tipo: 'ENTRADA',
          status: 'ATIVO',
          possuiComprovante: true,
        },
        {
          id: '15',
          data: '2026-09-15',
          descricao: 'Compra cancelada',
          categoria: { id: '4', nome: 'Material' },
          valor: '150.00',
          tipo: 'SAIDA',
          status: 'ESTORNADO',
          possuiComprovante: false,
        },
      ],
      paginacao: { pagina: 1, tamanhoPagina: 20, total: 2, totalPaginas: 1 },
    },
  },
};

function renderizar() {
  return render(
    <MemoryRouter>
      <TransactionsListPage />
    </MemoryRouter>,
  );
}

describe('TransactionsListPage', () => {
  it('formata data e valor, e mantém o tipo no nome acessível', async () => {
    autenticar();
    stubApi(LISTAGEM);

    renderizar();

    const tabela = await screen.findByRole('region', { name: 'Lançamentos' });

    expect(within(tabela).getByText('05/09/2026')).toBeInTheDocument();
    expect(within(tabela).getByLabelText(/Entrada de R\$\s*1\.310,00/)).toHaveTextContent(
      /\+R\$\s*1\.310,00/,
    );
    expect(within(tabela).getByLabelText(/Saída de R\$\s*150,00/)).toHaveTextContent(
      /-R\$\s*150,00/,
    );
  });

  // Sim e Nao viraram marcador, com o texto ficando so para leitor de tela.
  it('indica a presença de comprovante de forma acessível', async () => {
    autenticar();
    stubApi(LISTAGEM);

    renderizar();

    const tabela = await screen.findByRole('region', { name: 'Lançamentos' });

    expect(within(tabela).getByText('Possui comprovante')).toBeInTheDocument();
    expect(within(tabela).getByText('Sem comprovante')).toBeInTheDocument();
  });

  it('dá nome acessível completo ao link de detalhe', async () => {
    autenticar();
    stubApi(LISTAGEM);

    renderizar();

    expect(
      await screen.findByRole('link', { name: 'Ver detalhes de Mensalidades do mês corrente' }),
    ).toHaveAttribute('href', '/lancamentos/11');
  });

  // CA-F18-04: cada resultado leva ao detalhamento do lançamento.
  it('abre o detalhe ao escolher um lançamento na lista', async () => {
    autenticar();
    stubApi(LISTAGEM);
    const usuario = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/lancamentos']}>
        <Routes>
          <Route path="/lancamentos" element={<TransactionsListPage />} />
          <Route path="/lancamentos/:id" element={<h1>Detalhe do lançamento</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    await usuario.click(
      await screen.findByRole('link', { name: 'Ver detalhes de Mensalidades do mês corrente' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Detalhe do lançamento' }),
    ).toBeInTheDocument();
  });

  it('marca a linha estornada', async () => {
    autenticar();
    stubApi(LISTAGEM);

    renderizar();

    const tabela = await screen.findByRole('region', { name: 'Lançamentos' });
    const linha = within(tabela).getByText('Compra cancelada').closest('tr');

    expect(linha).toHaveClass('linha--estornada');
  });

  it('informa o total de lançamentos do período', async () => {
    autenticar();
    stubApi(LISTAGEM);

    renderizar();

    expect(await screen.findByText('2 lançamentos no período')).toBeInTheDocument();
  });

  // A tela abre no mes corrente, como o Extrato e o Relatorio, em vez de despejar o
  // historico inteiro de uma vez.
  it('abre consultando o mês corrente', async () => {
    autenticar();
    const api = stubApi(LISTAGEM);

    renderizar();

    await screen.findByText('2 lançamentos no período');

    const consulta = api.chamadasPara('/lancamentos').at(-1)!.url;

    expect(consulta).toContain(`dataInicio=${primeiroDiaDoMesAtual()}`);
    expect(consulta).toContain(`dataFim=${hojeISO()}`);
  });

  const SEM_RESULTADO = {
    ...LISTAGEM,
    '/lancamentos': {
      body: {
        dados: [],
        paginacao: { pagina: 1, tamanhoPagina: 20, total: 0, totalPaginas: 0 },
      },
    },
  };

  // Tres vazios diferentes, e cada um leva a uma saida diferente.
  it('distingue o mês sem movimento do caixa vazio', async () => {
    autenticar();
    const api = stubApi(SEM_RESULTADO);
    const usuario = userEvent.setup();

    renderizar();

    const mes = formatarCompetencia(mesAtual());

    expect(await screen.findByText(`Nenhum lançamento em ${mes}`)).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Ver todo o histórico' }));

    // Sem periodo nenhum e ainda sem resultado: aí sim o caixa nunca teve lançamento.
    expect(await screen.findByText('O caixa ainda está vazio')).toBeInTheDocument();

    const consulta = api.chamadasPara('/lancamentos').at(-1)!.url;

    expect(consulta).not.toContain('dataInicio=');
    expect(consulta).not.toContain('dataFim=');
  });

  it('oferece limpar os filtros quando o recorte do usuário não retorna nada', async () => {
    autenticar();
    stubApi(SEM_RESULTADO);
    const usuario = userEvent.setup();

    renderizar();

    await screen.findByText(`Nenhum lançamento em ${formatarCompetencia(mesAtual())}`);

    // Dia 2, e nao 1: o dia 1 e o inicio padrao, e o recorte continuaria sendo o do mes.
    await escolherDia(usuario, 'De', 2);
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));

    expect(await screen.findByText('Nenhum lançamento no período')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toBeInTheDocument();
  });

  // No celular os campos ficam recolhidos; o resumo e o que diz qual recorte esta valendo.
  it('resume os filtros em uso e abre os campos pelo botão Alterar', async () => {
    autenticar();
    stubApi(LISTAGEM);
    const usuario = userEvent.setup();

    renderizar();

    const periodo = `${formatarData(primeiroDiaDoMesAtual())} a ${formatarData(hojeISO())}`;
    expect(await screen.findByText(periodo)).toBeInTheDocument();
    await screen.findByRole('option', { name: 'Mensalidade' });

    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'ENTRADA');
    await usuario.selectOptions(screen.getByLabelText('Categoria'), '1');

    expect(screen.getByText(`${periodo} · entradas · Mensalidade`)).toBeInTheDocument();

    const alterar = screen.getByRole('button', { name: 'Alterar' });
    expect(alterar).toHaveAttribute('aria-expanded', 'false');

    await usuario.click(alterar);

    expect(screen.getByRole('button', { name: 'Ocultar' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('filtra por responsável entre os membros da organização em uso', async () => {
    autenticar();
    const api = stubApi({
      ...LISTAGEM,
      '/organizacoes/atual/contexto': { body: { organizacaoId: '7', papel: 'TESOUREIRO' } },
      '/organizacoes/7/membros': {
        body: {
          dados: [
            { usuario: { id: '42', nome: 'Rafaela Lima' } },
            { usuario: { id: '41', nome: 'Ana Souza' } },
          ],
        },
      },
    });
    const usuario = userEvent.setup();

    renderizar();

    const campo = await screen.findByLabelText('Responsável');
    await screen.findByRole('option', { name: 'Rafaela Lima' });

    // Em ordem alfabetica, e nao na ordem em que entraram na organizacao.
    expect(
      within(campo)
        .getAllByRole('option')
        .map((opcao) => opcao.textContent),
    ).toEqual(['Todos', 'Ana Souza', 'Rafaela Lima']);

    await usuario.selectOptions(campo, '42');

    const periodo = `${formatarData(primeiroDiaDoMesAtual())} a ${formatarData(hojeISO())}`;
    expect(screen.getByText(`${periodo} · Rafaela Lima`)).toBeInTheDocument();
    expect(api.chamadasPara('/lancamentos').at(-1)?.url).toContain('usuarioId=42');
  });

  it('mantém a listagem quando os responsáveis não carregam', async () => {
    autenticar('CONSULTOR');
    stubApi({
      ...LISTAGEM,
      '/organizacoes/atual/contexto': { status: 500, body: { erro: 'Erro interno' } },
    });

    renderizar();

    expect(await screen.findByRole('region', { name: 'Lançamentos' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Responsável')).getAllByRole('option')).toHaveLength(1);
  });

  it('mostra o erro da API quando a listagem não carrega', async () => {
    autenticar();
    stubApi({
      '/categorias': { body: { dados: [] } },
      '/lancamentos': { status: 500, body: { erro: 'Erro interno do servidor' } },
    });

    renderizar();

    expect(await screen.findByRole('alert')).toHaveTextContent('Erro interno do servidor');
  });
  // US31: o CSV sai do mesmo recorte que a tela mostra.
  describe('exportação CSV (US31)', () => {
    // A rota do CSV vem antes de /lancamentos, porque o stub casa a primeira rota contida na URL.
    const COM_CSV = {
      '/lancamentos/export.csv': { body: 'Data;Descricao' },
      ...LISTAGEM,
    };

    function prepararDownload() {
      const baixados: string[] = [];
      URL.createObjectURL = vi.fn(() => 'blob:csv');
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        baixados.push(this.download);
      });
      return baixados;
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('exporta com os filtros da tela e sem a paginação', async () => {
      autenticar();
      const api = stubApi(COM_CSV);
      const baixados = prepararDownload();
      const usuario = userEvent.setup();

      renderizar();

      await screen.findByRole('option', { name: 'Mensalidade' });
      await usuario.selectOptions(screen.getByLabelText('Tipo'), 'ENTRADA');
      await usuario.selectOptions(screen.getByLabelText('Categoria'), '1');
      await usuario.click(screen.getByRole('button', { name: 'Exportar CSV' }));

      await vi.waitFor(() => expect(baixados).toHaveLength(1));
      const [chamada] = api.chamadasPara('/lancamentos/export.csv');
      const query = new URL(chamada!.url, 'http://teste').searchParams;
      expect(Object.fromEntries(query)).toEqual({
        dataInicio: primeiroDiaDoMesAtual(),
        dataFim: hojeISO(),
        tipo: 'ENTRADA',
        categoriaId: '1',
      });
      expect(baixados[0]).toBe(`lancamentos-${primeiroDiaDoMesAtual()}-a-${hojeISO()}.csv`);
    });

    it('pede o período antes de exportar o histórico inteiro', async () => {
      autenticar();
      const api = stubApi({ '/lancamentos/export.csv': { body: '' }, ...SEM_RESULTADO });
      const usuario = userEvent.setup();

      renderizar();

      await usuario.click(await screen.findByRole('button', { name: 'Ver todo o histórico' }));
      await usuario.click(screen.getByRole('button', { name: 'Exportar CSV' }));

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Selecione uma data inicial e uma data final para exportar.',
      );
      expect(api.chamadasPara('/lancamentos/export.csv')).toHaveLength(0);
    });

    it('mostra o erro da API quando a exportação falha', async () => {
      autenticar();
      stubApi({
        '/lancamentos/export.csv': { status: 500, body: { erro: 'Erro ao exportar' } },
        ...LISTAGEM,
      });
      const usuario = userEvent.setup();

      renderizar();

      await usuario.click(await screen.findByRole('button', { name: 'Exportar CSV' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao exportar');
    });

    it('não oferece a exportação para CONSULTOR', async () => {
      autenticar('CONSULTOR');
      stubApi(LISTAGEM);

      renderizar();

      await screen.findByRole('region', { name: 'Lançamentos' });

      expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
    });
  });
});
