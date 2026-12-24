// Shop Floor's texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap a job to add its next step to the end of the machine’s queue.',
    ko: '작업을 누르면 다음 단계가 해당 기계의 대기열 끝에 추가됩니다.',
  },
  polish: {
    en: 'The outlined steps determine the finish time. Tap ⇄ to swap their order.',
    ko: '테두리로 표시한 단계에 따라 전체 작업이 끝나는 시간이 달라집니다. ⇄를 눌러 순서를 바꿔 보세요.',
  },
  measure: { en: 'Everything done after', ko: '모두 끝나기까지' },
  about: {
    en: [
      'Each job needs several machines in a specific order. Each machine can handle only one job at a time. Choosing which job goes first on each machine is called job shop scheduling.',
      'Follow the highlighted steps to see what sets the finish time. Sometimes leaving a machine idle for a few minutes lets a critical job start as soon as it arrives.',
      'optimaru moves a step or swaps two steps, then recalculates the earliest start time for each operation. It keeps the fastest schedule even when it explores slower ones.',
    ],
    ko: [
      '작업마다 기계를 거치는 순서가 정해져 있고, 기계 한 대는 한 번에 작업 하나만 처리할 수 있습니다. 기계별로 작업 순서를 정하는 일을 잡숍 스케줄링이라고 합니다.',
      '테두리로 표시한 단계를 따라가면 어떤 작업 때문에 전체 일정이 늦어지는지 알 수 있습니다. 기계를 잠시 비워 두면 중요한 작업을 도착하자마자 시작해 오히려 더 일찍 끝낼 수 있습니다.',
      'optimaru는 한 단계의 위치를 옮기거나 두 단계의 순서를 바꾼 뒤 각 단계를 언제부터 시작할 수 있는지 다시 계산합니다. 시간이 더 걸리는 일정도 검토하면서 가장 일찍 끝나는 일정을 기록합니다.',
    ],
  },
  next: {
    text: {
      en: 'Plan production and deliveries for the same week.',
      ko: '이번에는 한 주 동안의 생산과 배송 일정을 함께 짜 보세요.',
    },
    label: { en: 'Plan the whole company', ko: '회사 전체 계획하기' },
    path: 'whole-works/',
  },
};
