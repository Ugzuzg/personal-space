import { Trans } from '@lingui/react/macro';
import * as Plot from '@observablehq/plot';

import PlotFigure from './PlotFigure';

export function CompletionHistory({ data, gym = 'Akalla' }: { data: any; gym?: 'Akalla' | 'Solna' }) {
  return (
    <article>
      <h2>{gym === 'Akalla' ? <Trans>Akalla completion history</Trans> : <Trans>Solna completion history</Trans>}</h2>
      <p>
        <PlotFigure
          width={1200}
          options={{
            figure: true,
            grid: true,
            width: 1200,
            marginLeft: 80,
            marginRight: 100,
            marginBottom: 50,
            style: {
              fontFamily: 'Inter',
              fontSize: 'var(--size-step--1)',
            },
            marks: [
              Plot.ruleY(gym === 'Solna' ? [0, 170] : [0]),
              Plot.lineY(data, {
                x: 'date',
                y: 'sentToTheDay',
                stroke: '#ffd800',
              }),
              Plot.lineY(data, {
                x: 'date',
                y: 'totalOnTheDay',
                stroke: '#ff5151',
              }),
              Plot.frame(),
            ],
          }}
        />
      </p>
    </article>
  );
}
