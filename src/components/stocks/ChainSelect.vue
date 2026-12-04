<template>
    <!-- Ag secimi acilir listesi (Hisseler ag secimi ve hisse alim ekrani ortak). Yalniz sunum: secenekler ve secili deger
         disaridan gelir, secim `pick` olayiyla bildirilir; secim mantigi cagiranda. Kapaliyken TEK dugme (secili agin logosu + adi +
         ok); acikken liste dugmenin ALTINDA mutlak konumdadir (arka plan icerigi itilmez), yuksekligi sinirlidir ve kendi icinde
         DIKEY kayar; yatay kaydirma yok. z-10: satirlarin ustunde, Home in yapisik sekme satirinin (z-20) altinda. Disari tiklama, Escape ve odagin disari cikmasi listeyi kapatir. -->
    <div ref="root" data-chain-select class="relative w-fit max-w-full" @focusout="onFocusOut">
        <button
            ref="trigger"
            type="button"
            data-chain-select-trigger
            aria-haspopup="listbox"
            :aria-expanded="open ? 'true' : 'false'"
            class="inline-flex max-w-full items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181b] text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            @click="toggle"
        >
            <img v-if="current && current.logo" :src="current.logo" :alt="current.label" class="w-4 h-4 shrink-0 rounded-full object-contain">
            <span class="truncate">{{ current ? current.label : label }}</span>
            <svg class="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-zinc-500 transition-transform duration-150 motion-reduce:transition-none" :class="open ? 'rotate-180' : ''" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>

        <div
            v-if="open"
            role="listbox"
            data-chain-select-list
            :aria-label="label || undefined"
            class="absolute left-0 top-full mt-1 z-10 min-w-full w-max max-w-[16rem] max-h-60 overflow-y-auto overflow-x-hidden custom-scrollbar p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181b] shadow-md dark:shadow-none"
        >
            <button
                v-for="o in options"
                :key="String(o.value)"
                type="button"
                role="option"
                :data-chain-select-option="o.value"
                :aria-selected="isSelected(o) ? 'true' : 'false'"
                class="flex w-full items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                :class="isSelected(o) ? 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300' : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/5'"
                @click="choose(o)"
            >
                <img v-if="o.logo" :src="o.logo" :alt="o.label" class="w-4 h-4 shrink-0 rounded-full object-contain">
                <span class="min-w-0 flex-1 truncate">{{ o.label }}</span>
                <svg v-if="isSelected(o)" data-chain-select-check class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>
            </button>
        </div>
    </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'

const props = defineProps({
    // [{ value, label, logo? }]: liste sirasi cagiranin sirasidir. `logo` yoksa (orn. "Tumu") dugme ve satirda logo cizilmez.
    options: { type: Array, default: () => [] },
    // Secili secenegin degeri. Karsilastirma metin uzerinden (56 ile '56' ayni): zincir kimligi sayi ya da metin gelebilir.
    selected: { type: [Number, String], default: null },
    // Listenin erisilebilir adi; secili secenek yoksa dugmede de bu gorunur.
    label: { type: String, default: '' },
})
// Olay yuku secenegin ORIJINAL degeridir (cagiranin verdigi tur).
const emit = defineEmits(['pick'])

const open = ref(false)
const root = ref(null)
const trigger = ref(null)

const sameValue = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b)
const isSelected = (o) => sameValue(o.value, props.selected)
const current = computed(() => props.options.find(isSelected) ?? null)

// Dinleyiciler yalniz liste aciksa takili durur (acma -> takilir, kapatma ve kaldirilma -> sokulur). SSR'da document yoktur.
// Acan tiklama da belgeye kabarir ama hedef kok icindedir; onDocClick onu kapatmaz.
function attach() {
    if (typeof document === 'undefined') return
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onDocKeydown)
}
function detach() {
    if (typeof document === 'undefined') return
    document.removeEventListener('click', onDocClick)
    document.removeEventListener('keydown', onDocKeydown)
}

function openList() {
    open.value = true
    attach()
}

function close() {
    open.value = false
    detach()
}

function toggle() {
    if (open.value) close()
    else openList()
}

function choose(o) {
    emit('pick', o.value)
    close()
    // Odaktaki satir listeyle birlikte kalkar; klavye kullanicisi dugmede kalsin.
    trigger.value?.focus?.()
}

function onDocClick(e) {
    const el = root.value
    if (el && !el.contains(e.target)) close()
}

function onDocKeydown(e) {
    if (e.key !== 'Escape') return
    const odakIcerde = typeof document !== 'undefined' && Boolean(root.value?.contains?.(document.activeElement))
    close()
    // Odak listenin icindeyse dugmeye doner (satir kalkar); baska bir alandaysa (orn. tutar kutusu) ondan alinmaz.
    if (odakIcerde) trigger.value?.focus?.()
}

// Odak Tab ile bilesenin disina gidince kapanir. relatedTarget bos ise (satir kalkti, pencere odagi birakti) kapatmaz:
// o yollar yukaridaki secim ve disari tiklama ile zaten kapanir.
function onFocusOut(e) {
    const el = root.value
    const next = e.relatedTarget
    if (open.value && el && next && !el.contains(next)) close()
}

onBeforeUnmount(detach)
</script>
