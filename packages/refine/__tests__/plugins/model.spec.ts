import { UnstructuredList } from 'k8s-api-provider';
import { Deployment, DeploymentSpec } from 'kubernetes-types/apps/v1';
import {
  DeploymentModel,
  PodModel,
  ReplicaSetModel,
  WorkloadModel,
} from '../../src/models';
import { modelPlugin } from '../../src/plugins/model-plugin';
import {
  RawDeploymentList,
  RawPodList,
  RawReplicaSetList,
  mockGlobalStore,
} from './mock';

describe('PodModel', () => {
  modelPlugin.init(mockGlobalStore as any);

  it('format Pod', async () => {
    const podList = await modelPlugin.processData(RawPodList as UnstructuredList);
    const podModel = podList.items[0] as PodModel;

    expect(podModel.imageNames).toEqual([
      'quay.io/jetstack/cert-manager-controller:v1.8.0',
    ]);
    expect(podModel.restarts).toEqual(5);
    expect(podModel.readyDisplay).toEqual('1/1');
    expect(podModel.name).toEqual('cert-manager-7d6d974dbf-drn4r');
    expect(podModel.spec!.restartPolicy).toEqual('Always');
    expect(podModel.metadata!.name).toEqual('cert-manager-7d6d974dbf-drn4r');
    expect(typeof podModel.restore).toBe('function');
  });

  it('deploymentModel can scale', async () => {
    const deploymentList = await modelPlugin.processData(
      RawDeploymentList as UnstructuredList
    );
    const deploymentModel = deploymentList.items[0] as WorkloadModel;
    const newDeploymentYaml = deploymentModel.scale(5) as Deployment;

    expect(newDeploymentYaml.spec!.replicas).toEqual(5);
    expect((deploymentModel.spec as DeploymentSpec).replicas).toEqual(1);
    expect((deploymentModel._rawYaml.spec as DeploymentSpec).replicas).toEqual(1);
  });
});

describe('ReplicaSetModel', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('processes lists and watch objects without loading related resources', async () => {
    const getResource = jest.spyOn(mockGlobalStore, 'get');
    const replicaSetList = await modelPlugin.processData(
      RawReplicaSetList as UnstructuredList
    );
    const replicaSet = await modelPlugin.processItem({
      ...RawReplicaSetList.items[0],
      apiVersion: 'apps/v1',
      kind: 'ReplicaSet',
    });

    expect(getResource).not.toHaveBeenCalled();
    for (const model of [replicaSetList.items[0], replicaSet]) {
      expect(model).toBeInstanceOf(ReplicaSetModel);
      expect(model.restore()).toMatchObject(RawReplicaSetList.items[0]);
      expect(model.metadata.uid).toBe(RawReplicaSetList.items[0].metadata?.uid);
    }
  });
});

/** 验证控制器归属、异步资源加载和大量历史 ReplicaSet 下的查询行为。 */
describe('PodModel.getBelongToDeployment', () => {
  const replicaSetOwner = {
    apiVersion: 'apps/v1',
    kind: 'ReplicaSet',
    name: 'replicaset',
    uid: 'replicaset-uid',
    controller: true,
  };
  const deploymentOwner = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    name: 'deployment',
    uid: 'deployment-uid',
    controller: true,
  };
  let pod: PodModel;
  let replicaSet: ReplicaSetModel;
  let deployment: DeploymentModel;

  beforeEach(() => {
    pod = new PodModel(
      {
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: {
          name: 'pod',
          uid: 'pod-uid',
          namespace: 'namespace',
          ownerReferences: [{ ...replicaSetOwner }],
        },
        spec: { containers: [] },
        status: {},
      },
      mockGlobalStore
    );
    replicaSet = new ReplicaSetModel(
      {
        apiVersion: 'apps/v1',
        kind: 'ReplicaSet',
        metadata: {
          ...replicaSetOwner,
          namespace: 'namespace',
          ownerReferences: [{ ...deploymentOwner }],
        },
      } as any,
      mockGlobalStore
    );
    deployment = new DeploymentModel(
      {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { ...deploymentOwner, namespace: 'namespace' },
        spec: { template: { spec: { nodeName: 'node' } } },
      } as any,
      mockGlobalStore
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the complete deployment from controller references', () => {
    expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBe(deployment);
    expect(deployment.spec?.template.spec?.nodeName).toBe('node');
  });

  it('ignores ordinary owners before the controllers at both levels', () => {
    const ordinaryDeployment = new DeploymentModel(
      {
        ...deployment._rawYaml,
        metadata: {
          name: 'ordinary',
          uid: 'ordinary-deployment',
          namespace: 'namespace',
        },
      },
      mockGlobalStore
    );
    const ordinaryReplicaSet = new ReplicaSetModel(
      {
        ...replicaSet._rawYaml,
        metadata: {
          name: 'ordinary',
          uid: 'ordinary-replicaset',
          namespace: 'namespace',
          ownerReferences: [
            { ...deploymentOwner, name: 'ordinary', uid: 'ordinary-deployment' },
          ],
        },
      },
      mockGlobalStore
    );
    pod.metadata.ownerReferences!.unshift({
      ...replicaSetOwner,
      uid: 'ordinary-replicaset',
      controller: false,
    });
    replicaSet.metadata.ownerReferences!.unshift({
      ...deploymentOwner,
      uid: 'ordinary-deployment',
      controller: false,
    });

    expect(
      pod.getBelongToDeployment(
        [ordinaryDeployment, deployment],
        [ordinaryReplicaSet, replicaSet]
      )
    ).toBe(deployment);
  });

  it.each([false, undefined])(
    'rejects a ReplicaSet owner with controller=%s',
    controller => {
      pod.metadata.ownerReferences![0].controller = controller;
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
    }
  );

  it.each([false, undefined])(
    'rejects a Deployment owner with controller=%s',
    controller => {
      replicaSet.metadata.ownerReferences![0].controller = controller;
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
    }
  );

  it.each(['pod', 'replicaSet'])(
    'rejects missing or incompatible references on %s',
    resource => {
      const model = resource === 'pod' ? pod : replicaSet;
      const owner = { ...model.metadata.ownerReferences![0] };
      delete model.metadata.ownerReferences;
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
      model.metadata.ownerReferences = [];
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
      model.metadata.ownerReferences = [{ ...owner, kind: 'StatefulSet' }];
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
      model.metadata.ownerReferences = [{ ...owner, apiVersion: 'batch/v1' }];
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
    }
  );

  it.each(['replicaSet', 'deployment'])(
    'does not match %s by name or across namespaces',
    resource => {
      const model = resource === 'replicaSet' ? replicaSet : deployment;
      const uid = model.metadata.uid;
      model.metadata.uid = 'recreated-uid';
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
      model.metadata.uid = uid;
      model.metadata.namespace = 'other-namespace';
      expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBeUndefined();
    }
  );

  it('uses current resource data after loading, deletion and owner changes', () => {
    expect(pod.getBelongToDeployment([], [])).toBeUndefined();
    expect(pod.getBelongToDeployment([deployment], [])).toBeUndefined();
    expect(pod.getBelongToDeployment([], [replicaSet])).toBeUndefined();
    expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBe(deployment);
    expect(pod.getBelongToDeployment([], [replicaSet])).toBeUndefined();
    deployment.metadata.uid = 'new-deployment-uid';
    replicaSet.metadata.ownerReferences![0].uid = 'new-deployment-uid';
    expect(pod.getBelongToDeployment([deployment], [replicaSet])).toBe(deployment);
  });

  /** 在数组前、中、尾部模拟一页查询，禁止退化为遍历 ReplicaSet.pods 的嵌套扫描。 */
  it.each([0, 499, 999])(
    'finds the target at deployment position %s among 10000 replica sets without nested scans',
    position => {
      const deployments = Array.from(
        { length: 1000 },
        (_item, index) =>
          new DeploymentModel(
            {
              ...deployment._rawYaml,
              metadata: {
                name: `deployment-${index}`,
                uid: `deployment-${index}`,
                namespace: 'namespace',
              },
            },
            mockGlobalStore
          )
      );
      const replicaSets = Array.from(
        { length: 10000 },
        (_item, index) =>
          new ReplicaSetModel(
            {
              ...replicaSet._rawYaml,
              metadata: {
                name: `replicaset-${index}`,
                uid: `replicaset-${index}`,
                namespace: 'namespace',
                ownerReferences: [
                  {
                    ...deploymentOwner,
                    name: `deployment-${Math.floor(index / 10)}`,
                    uid: `deployment-${Math.floor(index / 10)}`,
                  },
                ],
              },
            },
            mockGlobalStore
          )
      );
      pod.metadata.ownerReferences![0].uid = replicaSets[position * 10 + 9].metadata.uid!;
      const nestedScan = jest
        .spyOn(DeploymentModel.prototype, 'getReplicaSets')
        .mockImplementation(() => {
          throw new Error('归属查询不能嵌套扫描全部 ReplicaSet');
        });
      Object.defineProperty(replicaSets[position * 10 + 9], 'pods', {
        get() {
          throw new Error('归属查询不能依赖 ReplicaSet.pods');
        },
      });

      for (let row = 0; row < 50; row++) {
        expect(pod.getBelongToDeployment(deployments, replicaSets)).toBe(
          deployments[position]
        );
      }
      expect(nestedScan).not.toHaveBeenCalled();
    }
  );
});
