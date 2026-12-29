import { notFound } from '@tanstack/react-router';
import fs from 'node:fs/promises';
import pl from 'nodejs-polars';

const boulderScores = [
  { score: 12, v: 'VB', font: '2' },
  { score: 18, v: 'VB', font: '2+' },
  { score: 24, v: 'VB+', font: '3' },
  { score: 30, v: 'VB+', font: '3+' },
  { score: 36, v: 'V0-', font: '4' },
  { score: 42, v: 'V0', font: '4+' },
  { score: 48, v: 'V1', font: '5' },
  { score: 54, v: 'V2', font: '5+' },
  { score: 60, v: 'V3', font: '6a' },
  { score: 66, v: 'V3', font: '6a+' },
  { score: 72, v: 'V4', font: '6b' },
  { score: 78, v: 'V4', font: '6b+' },
  { score: 84, v: 'V5', font: '6c' },
  { score: 90, v: 'V5', font: '6c+' },
  { score: 96, v: 'V6', font: '7a' },
  { score: 102, v: 'V7', font: '7a+' },
  { score: 108, v: 'V7', font: '7b' },
  { score: 114, v: 'V8', font: '7b+' },
  { score: 120, v: 'V9', font: '7c' },
  { score: 126, v: 'V10', font: '7c+' },
].map((grade) => ({ ...grade, font: grade.font.toUpperCase() }));

const gradeToNumber = boulderScores.reduce((acc, grade) => {
  acc[grade.font] = grade.score;
  return acc;
}, {});

function computeGymCompletion(boulders: pl.DataFrame, ascents: pl.DataFrame, gymId: number) {
  const gymBoulders = boulders.filter(pl.col('gym_id').eq(pl.lit(gymId)));

  const completion = gymBoulders
    .filter(pl.col('archived').eq(pl.lit(false)))
    .join(ascents, {
      how: 'left',
      leftOn: 'nid',
      rightOn: 'ascendable_id',
    })
    .groupBy('difficulty')
    .agg(
      pl.col('type').count().alias('sent'),
      pl.col('id').count().alias('all'),
      pl.col('type').count().cast(pl.Float64).div(pl.col('id').count()).alias('completion'),
    )
    .toRecords();

  const gymBouldersWithAscents = gymBoulders.join(ascents, {
    how: 'left',
    leftOn: 'nid',
    rightOn: 'ascendable_id',
  });

  const firstSentMs = gymBouldersWithAscents.getColumn('sent_at').min() as number | null;
  const start = (() => {
    if (gymId === 59) {
      return new Date('2026-07-01');
    }
    return firstSentMs != null ? new Date(firstSentMs) : new Date(2018, 5, 21);
  })();

  const end = (() => {
    if (gymId === 69) {
      return new Date('2026-12-20');
    }
    return new Date(Date.now() + 24 * 60 * 60 * 1000);
  })();

  const days: Date[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    days.push(new Date(d));
  }

  const afterCreated = pl
    .when(pl.col('boulder_created_at').gt(pl.col('sent_at')))
    .then(pl.col('boulder_created_at'))
    .otherwise(pl.col('sent_at'));

  const sentStartExpr = pl
    .when(
      pl
        .col('boulder_archived_at')
        .isNotNull()
        .and(afterCreated.gt(pl.col('boulder_archived_at'))),
    )
    .then(pl.col('boulder_archived_at'))
    .otherwise(afterCreated);

  const sentBoulders = gymBouldersWithAscents.filter(pl.col('sent_at').isNotNull());

  const events = pl
    .concat([
      gymBouldersWithAscents.select(
        pl.col('boulder_created_at').alias('ts'),
        pl.lit(1).cast(pl.Int32).alias('totalDelta'),
        pl.lit(0).cast(pl.Int32).alias('sentDelta'),
      ),
      gymBouldersWithAscents
        .filter(pl.col('boulder_archived_at').isNotNull())
        .select(
          pl.col('boulder_archived_at').cast(pl.Int64).add(1).cast(pl.Datetime('ms')).alias('ts'),
          pl.lit(-1).cast(pl.Int32).alias('totalDelta'),
          pl.lit(0).cast(pl.Int32).alias('sentDelta'),
        ),
      sentBoulders.select(
        sentStartExpr.alias('ts'),
        pl.lit(0).cast(pl.Int32).alias('totalDelta'),
        pl.lit(1).cast(pl.Int32).alias('sentDelta'),
      ),
      sentBoulders
        .filter(pl.col('boulder_archived_at').isNotNull())
        .select(
          pl.col('boulder_archived_at').cast(pl.Int64).add(1).cast(pl.Datetime('ms')).alias('ts'),
          pl.lit(0).cast(pl.Int32).alias('totalDelta'),
          pl.lit(-1).cast(pl.Int32).alias('sentDelta'),
        ),
    ])
    .sort('ts')
    .withColumns(
      pl.col('totalDelta').cumSum().alias('totalOnTheDay'),
      pl.col('sentDelta').cumSum().alias('sentToTheDay'),
    )
    .select('ts', 'totalOnTheDay', 'sentToTheDay');

  const daysDf = pl
    .DataFrame({ date: days })
    .withColumns(pl.col('date').cast(pl.Datetime('ms')))
    .sort('date');

  const completionHistory = daysDf
    .joinAsof(events, { leftOn: 'date', rightOn: 'ts', strategy: 'backward' })
    .select(pl.col('date'), pl.col('totalOnTheDay').fillNull(0), pl.col('sentToTheDay').fillNull(0))
    .toRecords();

  return {
    completion,
    completionHistory,
  };
}

export async function readDataFrameOfUser(userId: string) {
  const ascentsPath = `../data/ascents_${userId}.jsonl`;

  try {
    await fs.stat(ascentsPath);
  } catch (e) {
    throw notFound();
  }

  let ascents = pl
    .scanJson(`../data/ascents_${userId}.jsonl`, {
      inferSchemaLength: null,
    })
    .collectSync();

  ascents = ascents
    .withColumns(
      ascents.getColumn('created_at').str.strptime(pl.Datetime, '%Y-%m-%d %H:%M:%S %z').cast(pl.Datetime('ms')),
      ascents.getColumn('updated_at').str.strptime(pl.Datetime, '%Y-%m-%d %H:%M:%S %z').cast(pl.Datetime('ms')),
      ascents.getColumn('date').str.strptime(pl.Date, '%Y-%m-%d').cast(pl.Datetime('ms')).alias('sent_at'),
      ascents.getColumn('ascendable_type').cast(pl.Categorical),
      ascents.getColumn('grading_system').cast(pl.Categorical),
      pl.col('difficulty').replace({ old: gradeToNumber }).cast(pl.Float32).alias('numberDifficulty'),
      pl.col('type').replace(['f', 'rp'], ['flash', 'redpoint']),
    )
    .withColumns(pl.col('created_at').dt.year().alias('year'))
    // remove repeat ascents
    .unique({ subset: 'ascendable_id', keep: 'first' })
    // remove colored grades
    .filter(pl.col('difficulty').str.contains('tejp').not());

  const removalDates: Record<string, string | null> = JSON.parse(
    await fs.readFile('../data/removal-dates.json', 'utf-8'),
  );
  const removalRecords = Object.entries(removalDates)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([id, archivedAt]) => ({
      nid: Number(id),
      removal_archived_at: archivedAt,
    }));

  let boulders = pl
    .scanJson('../data/gym_boulders.jsonl', {
      inferSchemaLength: null,
    })
    .collectSync()
    .withColumns(
      pl.col('route_card_label').str.slice(0, 3),
      pl.col('set_at').str.strptime(pl.Datetime, '%Y-%m-%d %H:%M:%S %z').cast(pl.Datetime('ms')),
      pl.col('id').cast(pl.Int64).alias('nid'),
      pl
        .col('created_at')
        .str.strptime(pl.Datetime, '%Y-%m-%d %H:%M:%S %z')
        .cast(pl.Datetime('ms'))
        .alias('boulder_created_at'),
      pl
        .col('updated_at')
        .str.strptime(pl.Datetime, '%Y-%m-%d %H:%M:%S %z')
        .cast(pl.Datetime('ms'))
        .alias('boulder_updated_at'),
      pl
        .col('expiration_date')
        .str.strptime(pl.Datetime, '%Y-%m-%d %H:%M:%S %z')
        .cast(pl.Datetime('ms'))
        .alias('boulder_expiration_at'),
    );

  if (removalRecords.length > 0) {
    const removalDf = pl
      .DataFrame(removalRecords)
      .withColumns(
        pl.col('nid').cast(pl.Int64),
        pl.col('removal_archived_at').str.strptime(pl.Datetime, '%Y-%m-%dT%H:%M:%SZ').cast(pl.Datetime('ms')),
      );
    boulders = boulders.join(removalDf, { how: 'left', on: 'nid' });
  } else {
    boulders = boulders.withColumns(pl.lit(null).cast(pl.Datetime('ms')).alias('removal_archived_at'));
  }

  boulders = boulders.withColumns(
    pl
      .when(pl.col('archived'))
      .then(
        (() => {
          /**
           * Boulder's archived datetime can be computed from the updated_at datetime,  
           * as it's the last time it was updated before becoming archived.  
           */
          const fallbackArchivedAt = pl
            .when(
              pl
                .col('boulder_expiration_at')
                .isNotNull()
                .and(pl.col('boulder_expiration_at').lt(pl.col('boulder_updated_at'))),
            )
            .then(pl.col('boulder_expiration_at'))
            .otherwise(pl.col('boulder_updated_at'));
          return pl
            .when(pl.col('removal_archived_at').isNotNull())
            .then(pl.col('removal_archived_at'))
            .otherwise(fallbackArchivedAt);
        })(),
      )
      .otherwise(pl.lit(null))
      .alias('boulder_archived_at'),
  );

  let detailedAscents = ascents
    .join(boulders, {
      leftOn: 'ascendable_id',
      rightOn: 'nid',
    })
    .sort(pl.col('created_at'));

  const cpr = detailedAscents
    .groupBy(pl.col('created_at').dt.strftime('%Y-%U').alias('week'), 'type')
    .agg(
      pl.col('created_at').first(),
      pl.col('difficulty').min().alias('difficultyMin'),
      pl.col('difficulty').max().alias('difficultyMax'),
      pl.col('numberDifficulty').min().sub(3).alias('numberDifficultyMin'),
      pl.col('numberDifficulty').max().alias('numberDifficultyMax'),
      pl.col('created_at').count().alias('count'),
    )
    .toRecords();

  const timeline = detailedAscents
    .groupBy(pl.col('created_at').dt.strftime('%Y-%U').alias('grouped'))
    .agg(
      pl.col('created_at').first().cast(pl.Date).alias('date'),
      pl.col('created_at').first().dt.year().alias('year'),
      pl.col('created_at').first().dt.week().alias('week'),
      pl.col('created_at').first().dt.month().alias('month'),
      pl.col('numberDifficulty').sum().alias('totalNumberDifficulty'),
      pl.col('created_at').count().alias('count'),
      pl.col('difficulty'),
    )
    .toRecords();

  const bar = detailedAscents.select('difficulty', 'year', 'type', 'parent_name', 'route_setter').toRecords();

  const akalla = computeGymCompletion(boulders, ascents, 59);
  const solna = computeGymCompletion(boulders, ascents, 69);

  return {
    bar,
    cpr,
    timeline,
    completion: akalla.completion,
    completionHistory: akalla.completionHistory,
    solnaCompletionHistory: solna.completionHistory,
  };
}
