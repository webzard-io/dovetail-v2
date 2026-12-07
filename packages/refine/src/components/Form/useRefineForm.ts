import { Unstructured } from 'k8s-api-provider';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import usePathMap from 'src/hooks/usePathMap';
import { getCommonErrors } from 'src/utils/error';
import { transformResourceKindInSentence } from 'src/utils/string';
import {
  CommonFormConfig,
  ErrorBody,
  RefineFormConfig,
  ResourceConfig,
} from '../../types';
import { useForm, UseFormProps } from './useReactHookForm';

interface UseRefineFormOptions {
  initialValues?: Record<string, unknown>;
  onBeforeSubmitError?: (errors: string[]) => void;
  onSubmitStart?: () => void;
  onSubmitAbort?: () => void;
}

export const useRefineForm = (props: {
  formConfig?: RefineFormConfig & CommonFormConfig;
  id?: string;
  resourceConfig: Pick<
    ResourceConfig,
    'name' | 'displayName' | 'kind' | 'initValue' | 'formConfig' | 'dataProviderName'
  >;
  refineProps?: UseFormProps['refineCoreProps'];
  options?: UseRefineFormOptions;
}) => {
  const { formConfig, resourceConfig, id, refineProps, options } = props;
  const { transformInitValues, transformApplyValues } = usePathMap({
    pathMap: formConfig?.pathMap,
    transformInitValues: formConfig?.transformInitValues,
    transformApplyValues: formConfig?.transformApplyValues,
  });
  const [responseErrorMsgs, setResponseErrorMsgs] = useState<string[]>([]);
  const { i18n } = useTranslation();
  const result = useForm({
    mode: 'onTouched',
    reValidateMode: 'onChange',
    refineCoreProps: {
      errorNotification: false,
      successNotification: () => {
        if (formConfig?.successMessage) {
          const msg = typeof formConfig.successMessage === 'function'
            ? formConfig.successMessage(id ? 'edit' : 'create')
            : formConfig.successMessage;
          return { message: msg, description: 'Success', type: 'success' as const };
        }
        const formValue = result.getValues() as Unstructured;

        return {
          message: i18n
            .t(id ? 'dovetail.edit_resource_success' : 'dovetail.create_success_toast', {
              kind: transformResourceKindInSentence(
                resourceConfig.displayName || resourceConfig.kind,
                i18n.language
              ),
              name: formValue.metadata?.name,
              interpolation: { escapeValue: false },
            })
            .trim(),
          description: 'Success',
          type: 'success' as const,
        };
      },
      resource: resourceConfig.name,
      action: id ? 'edit' : 'create',
      id,
      dataProviderName: resourceConfig.dataProviderName,
      liveMode: id ? 'auto' : 'off',
      ...refineProps,
    },
    defaultValues: options?.initialValues || resourceConfig?.initValue,
    transformApplyValues,
    transformInitValues,
    beforeSubmit: formConfig?.beforeSubmit,
    onBeforeSubmitError: options?.onBeforeSubmitError,
    onSubmitStart: options?.onSubmitStart,
    onSubmitAbort: options?.onSubmitAbort,
    ...formConfig?.useFormProps,
  });

  const mutationError = result.refineCore.mutationResult.error;
  const handledErrorRef = useRef<typeof mutationError>();

  // 每个请求错误只处理一次：自己读取响应体后 bodyUsed 也会变为 true，
  // 若依赖 bodyUsed 判断，会在重渲染时用 statusText 覆盖已解析出的详细错误
  useEffect(() => {
    if (!mutationError || handledErrorRef.current === mutationError) {
      return;
    }

    handledErrorRef.current = mutationError;

    const { response, message } = mutationError;
    const showMessage = () => {
      if (message) {
        setResponseErrorMsgs([message]);
      }
    };

    // 响应体已被其他逻辑（如 409 重试）读取，或没有响应时，直接展示错误文案
    if (!response?.json || response.bodyUsed) {
      showMessage();
      return;
    }

    response
      .json()
      .then((body: ErrorBody) => {
        if (handledErrorRef.current !== mutationError) {
          return;
        }

        setResponseErrorMsgs(
          ([] as string[]).concat(
            formConfig?.formatError?.(body) || getCommonErrors(body, i18n)
          )
        );
      })
      .catch(() => {
        if (handledErrorRef.current === mutationError) {
          showMessage();
        }
      });
  }, [formConfig, i18n, mutationError]);

  return {
    formResult: result,
    responseErrorMsgs,
    beforeSubmitErrors: result.beforeSubmitErrors,
  };
};
