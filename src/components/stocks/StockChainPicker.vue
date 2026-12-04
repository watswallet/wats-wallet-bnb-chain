<template>
    <!-- Hisse sayfasi ag secici. Yalniz sunum: secim mantigi useIssuerSwitch.pickChain'de
         (cuzdanin aktif agi DEGISMEZ). Cok agda ACILIR LISTE (ChainSelect; sigmayan cipler yatay kaydirma cubugu
         cikariyordu), tek agda sade etiket. -->
    <div v-if="rows.length > 1" data-stock-chain-chips role="group" :aria-label="$t('stockChain.label')">
        <ChainSelect :options="options" :selected="selectedValue" :label="$t('stockChain.label')" @pick="$emit('pick', $event)" />
    </div>
    <div v-else-if="rows.length === 1" data-stock-chain-label class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
        <img :src="chainLogo(rows[0].chainId)" :alt="chainName(rows[0].chainId)" class="w-4 h-4 rounded-full object-contain">
        <span>{{ $t('stockChain.single', { network: chainName(rows[0].chainId) }) }}</span>
    </div>
</template>

<script setup>
import { computed } from 'vue'
import { ALL_CHAINS } from '../../data/chains'
import { isSameChainId } from '../../utils/vm'
import { chainLogo } from '../../utils/chainLogo'
import ChainSelect from './ChainSelect.vue'

const props = defineProps({
    // useIssuerSwitch.chainRows: secili ihraccinin katalog satirlari
    rows: { type: Array, default: () => [] },
    // Secili zincir (selected_token_ref.chainId)
    selected: { type: [Number, String], default: null },
})
defineEmits(['pick'])

// Liste sirasi satir sirasidir (useIssuerSwitch.chainRows); secenek degeri zincir kimligi, olay yuku de odur.
const options = computed(() => props.rows.map((r) => ({ value: r.chainId, label: chainName(r.chainId), logo: chainLogo(r.chainId) })))

// Eslesme sayiyla (onceki cip aria-pressed kurali): secili zincir kimligi metin ya da sayi gelse de ayni satira denk gelir.
const selectedValue = computed(() => options.value.find((o) => Number(o.value) === Number(props.selected))?.value ?? null)

function chainName(chainId) {
    return ALL_CHAINS.find((c) => isSameChainId(c.chainId, chainId))?.name ?? String(chainId)
}
</script>
