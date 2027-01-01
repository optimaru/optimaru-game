// Round Trip against the real engine module.
import { testLoopGame } from '@/lib/testing/loopGame';
import { model } from './model';

testLoopGame(model, '10');
