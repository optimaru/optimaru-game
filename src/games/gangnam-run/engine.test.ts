// Gangnam Run against the real engine module.
import { readRoads } from '@/lib/roads/node';
import { testLoopGame } from '@/lib/testing/loopGame';
import { openCity } from './city';
import { model } from './model';

await openCity(() => readRoads('gangnam'));

testLoopGame(model, '8');
