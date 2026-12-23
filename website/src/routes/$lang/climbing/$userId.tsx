import { Trans } from '@lingui/react/macro';
import { createFileRoute } from '@tanstack/react-router';

import { Bar } from '~/components/Bar';
import { Completion } from '~/components/Completion';
import { CompletionHistory } from '~/components/CompletionHistory';
import { Cpr } from '~/components/Cpr';
import { Timeline } from '~/components/Timeline';
import { readDataFrame } from '~/utils/readDataFrame.functions';

export const Route = createFileRoute('/$lang/climbing/$userId')({
  loader: async (options) => {
    return await readDataFrame({ data: +options.params.userId });
  },
  component: RouteClimbing,
});

export function Climbing({
  cpr,
  timeline,
  bar,
  completion,
  completionHistory,
  solnaCompletionHistory,
}: {
  cpr: any;
  timeline: any;
  bar: any;
  completion: any;
  completionHistory: any;
  solnaCompletionHistory: any;
}) {
  return (
    <section>
      <h1>
        <Trans>Climbing</Trans>
      </h1>
      <Completion data={completion} gym="Akalla" />
      <CompletionHistory data={completionHistory} gym="Akalla" />
      <Cpr data={cpr} />
      <Timeline data={timeline} />
      <Bar data={bar} />
      <CompletionHistory data={solnaCompletionHistory} gym="Solna" />
    </section>
  );
}

function RouteClimbing() {
  const { cpr, timeline, bar, completion, completionHistory, solnaCompletionHistory } = Route.useLoaderData();

  return (
    <Climbing
      cpr={cpr}
      timeline={timeline}
      bar={bar}
      completion={completion}
      completionHistory={completionHistory}
      solnaCompletionHistory={solnaCompletionHistory}
    />
  );
}
