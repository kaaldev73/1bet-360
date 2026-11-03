import * as React from 'react';
import { fixtureAdapter } from './adapter';
import type { ScheduleAdapter } from './adapter';
import { dataverseAdapter, webApiStore } from './adapter/dataverse';
import type { PlanningWindow } from './adapter/dataverse';
import { IInputs, IOutputs } from './generated/ManifestTypes';
import { Timeline } from './ui/Timeline';

const DEFAULT_WINDOW_DAYS = 15;

export class CapacityTimeline implements ComponentFramework.ReactControl<IInputs, IOutputs> {
  private adapter: ScheduleAdapter | null = null;
  private adapterKey = '';

  public init(): void {}

  public updateView(context: ComponentFramework.Context<IInputs>): React.ReactElement {
    return React.createElement(Timeline, {
      adapter: this.adapterFor(context),
      division: context.parameters.division?.raw ?? undefined,
    });
  }

  public getOutputs(): IOutputs {
    return {};
  }

  public destroy(): void {}

  // The same adapter across renders unless the inputs change, so the timeline doesn't reload every time.
  private adapterFor(context: ComponentFramework.Context<IInputs>): ScheduleAdapter {
    const source = context.parameters.source?.raw ?? 'dataverse';
    const window: PlanningWindow = {
      start: context.parameters.windowStart?.raw || thisMonday(),
      days: context.parameters.windowDays?.raw || DEFAULT_WINDOW_DAYS,
    };
    const key = `${source} ${window.start} ${window.days}`;
    if (!this.adapter || key !== this.adapterKey) {
      this.adapter = source === 'fixture'
        ? fixtureAdapter()
        : dataverseAdapter(webApiStore(context.webAPI), window);
      this.adapterKey = key;
    }
    return this.adapter;
  }
}

// Monday of the current week, as an ISO date in the user's time zone.
function thisMonday(): string {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
