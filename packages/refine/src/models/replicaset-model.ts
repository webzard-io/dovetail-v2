import { GlobalStore, Unstructured } from 'k8s-api-provider';
import type { ReplicaSet } from 'kubernetes-types/apps/v1';
import { ResourceModel } from './resource-model';

type RequiredReplicaSet = Required<ReplicaSet> & Unstructured;

export class ReplicaSetModel extends ResourceModel<RequiredReplicaSet> {
  public declare spec?: RequiredReplicaSet['spec'];
  public declare status?: RequiredReplicaSet['status'];

  constructor(
    public _rawYaml: RequiredReplicaSet,
    _globalStore: GlobalStore
  ) {
    super(_rawYaml, _globalStore);
  }

  get revision() {
    return this.metadata?.annotations?.['deployment.kubernetes.io/revision'];
  }

  get ownerDeploymentName() {
    // 获取所属的Deployment名称
    const ownerRef = this.metadata.ownerReferences?.find(
      ref => ref.kind === 'Deployment' && ref.apiVersion === 'apps/v1'
    );
    return ownerRef?.name;
  }
}
