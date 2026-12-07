import { renderHook } from '@testing-library/react-hooks';
import { useRefineForm } from '../../src/components/Form/useRefineForm';

type MockMutationError = {
  message?: string;
  response?: { bodyUsed: boolean; json: () => Promise<unknown> };
};

let mutationError: MockMutationError | undefined;

jest.mock('../../src/components/Form/useReactHookForm', () => ({
  // 真实 useForm 每次渲染都返回新对象，这里保持一致以覆盖 effect 重复执行的场景
  useForm: () => ({
    refineCore: { mutationResult: { error: mutationError } },
    beforeSubmitErrors: [],
    getValues: () => ({}),
  }),
}));

jest.mock('src/hooks/usePathMap', () => ({
  __esModule: true,
  default: () => ({ transformInitValues: undefined, transformApplyValues: undefined }),
}));

jest.mock('src/utils/error', () => ({
  getCommonErrors: (body: { details?: { causes?: { message: string }[] } }) =>
    body.details?.causes?.map(cause => cause.message) || [],
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { t: (key: string) => key, language: 'zh-CN' } }),
}));

const NAME_INVALID_MESSAGE = 'metadata.name: Invalid value: "sc-RT"';

// 模拟 fetch Response：调用 json() 后 bodyUsed 立即变为 true
function createResponse(body: unknown) {
  const response = {
    bodyUsed: false,
    json: jest.fn(() => {
      response.bodyUsed = true;

      return Promise.resolve(body);
    }),
  };

  return response;
}

function renderRefineForm() {
  return renderHook(() =>
    useRefineForm({
      resourceConfig: { name: 'storageclasses', kind: 'StorageClass' },
    })
  );
}

describe('useRefineForm response errors', () => {
  afterEach(() => {
    mutationError = undefined;
  });

  it('keeps detailed errors from response body instead of falling back to statusText', async () => {
    const response = createResponse({
      details: { causes: [{ message: NAME_INVALID_MESSAGE }] },
    });

    mutationError = { message: 'Unprocessable Entity', response };

    const { result, rerender, waitFor } = renderRefineForm();

    await waitFor(() =>
      expect(result.current.responseErrorMsgs).toEqual([NAME_INVALID_MESSAGE])
    );

    rerender();

    expect(result.current.responseErrorMsgs).toEqual([NAME_INVALID_MESSAGE]);
    expect(response.json).toHaveBeenCalledTimes(1);
  });

  it('shows error message when response body has been consumed elsewhere', () => {
    mutationError = {
      message: 'conflict',
      response: { bodyUsed: true, json: jest.fn() },
    };

    const { result } = renderRefineForm();

    expect(result.current.responseErrorMsgs).toEqual(['conflict']);
  });

  it('shows error message when there is no response', () => {
    mutationError = { message: 'Network Error' };

    const { result } = renderRefineForm();

    expect(result.current.responseErrorMsgs).toEqual(['Network Error']);
  });

  it('falls back to error message when response body is not JSON', async () => {
    mutationError = {
      message: 'Unprocessable Entity',
      response: {
        bodyUsed: false,
        json: () => Promise.reject(new SyntaxError('Unexpected token')),
      },
    };

    const { result, waitFor } = renderRefineForm();

    await waitFor(() =>
      expect(result.current.responseErrorMsgs).toEqual(['Unprocessable Entity'])
    );
  });
});
