import * as React from 'react';
import { fixtureAdapter } from './adapter';
import { IInputs, IOutputs } from './generated/ManifestTypes';
import { Timeline } from './ui/Timeline';

export class CapacityTimeline implements ComponentFramework.ReactControl<IInputs, IOutputs> {
  public init(): void {}

  public updateView(context: ComponentFramework.Context<IInputs>): React.ReactElement {
    return React.createElement(Timeline, {
      adapter: fixtureAdapter,
      division: context.parameters.division?.raw ?? undefined,
    });
  }

  public getOutputs(): IOutputs {
    return {};
  }

  public destroy(): void {}
}
