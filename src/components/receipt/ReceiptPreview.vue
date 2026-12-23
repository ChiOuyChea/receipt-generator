<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ReceiptHeader from './ReceiptHeader.vue'
import ReceiptFooter from './ReceiptFooter.vue'
import { deliveryServiceName, isPickup } from '../../lib/orders'
import { formatCurrency } from '../../lib/utils'
import { hasWarranty, warrantyPrintedText } from '../../lib/warranty'
import { WARRANTY_ICON_URL } from './warrantyIcon'

const { t } = useI18n()

const props = defineProps({
  products: {
    type: Array,
    required: true,
  },
  customerInfo: {
    type: Object,
    required: true,
  },
  totals: {
    type: Object,
    required: true,
  },
  receiptNumber: {
    type: String,
    required: true,
  },
  receiptDate: {
    type: String,
    required: true,
  },
  receiptWidth: {
    type: Number,
    default: 794,
  },
  // The receipt date (ISO): warranty end dates count from it.
  issuedOn: {
    type: String,
    default: '',
  },
  // The shop's warranty conditions, printed when a product has a warranty.
  warrantyTerms: {
    type: String,
    default: '',
  },
})

// "Warranty 6 months · until Jun 13, 2027" per product id ('' without a warranty).
const warrantyLines = computed(() =>
  Object.fromEntries(props.products.map((product) => [product.id, warrantyPrintedText(t, product.warranty, props.issuedOn, 'standard')])),
)

const printedWarrantyTerms = computed(() => (props.products.some(hasWarranty) ? props.warrantyTerms.trim() : ''))

const deliveryService = computed(() => deliveryServiceName(t, props.customerInfo))
// Collected at the shop: no address, and no phone line without a phone.
const pickup = computed(() => isPickup(props.customerInfo))
</script>

<template>
  <article class="pdf-receipt" :style="{ width: receiptWidth + 'px' }">
    <ReceiptHeader :receipt-number="receiptNumber" :receipt-date="receiptDate" />

    <h2 class="pdf-section-title">{{ t('pdf.customer') }}</h2>
    <section class="pdf-customer-grid">
      <div>
        <p class="pdf-customer-name">
          <span class="pdf-label">{{ t('dialog.customerName') }}:</span>
        </p>
        <p v-if="!pickup || customerInfo.phoneNumber" class="pdf-copy">
          <span class="pdf-label">{{ t('dialog.phoneNumber') }}:</span>
        </p>
        <p v-if="!pickup" class="pdf-copy">
          <span class="pdf-label">{{ t('dialog.deliveryAddress') }}:</span>
        </p>
        <p v-if="deliveryService" class="pdf-copy">
          <span class="pdf-label">{{ t('pdf.deliveryService') }}:</span>
        </p>
      </div>
      <div>
        <p class="pdf-customer-name">
          <span class="pdf-customer-info">{{ customerInfo.customerName || t('pdf.walkIn') }}</span>
        </p>
        <p v-if="!pickup || customerInfo.phoneNumber" class="pdf-copy">
          <span class="pdf-customer-info">{{ customerInfo.phoneNumber }}</span>
        </p>
        <p v-if="!pickup" class="pdf-copy">
          <span class="pdf-customer-info">{{ customerInfo.deliveryAddress }}</span>
        </p>
        <p v-if="deliveryService" class="pdf-copy">
          <span class="pdf-customer-info">{{ deliveryService }}</span>
        </p>
      </div>
    </section>

    <section class="pdf-table-wrap">
      <table class="pdf-table">
        <thead>
          <tr>
            <th>{{ t('pdf.productName') }}</th>
            <th class="pdf-align-right">{{ t('pdf.quantity') }}</th>
            <th class="pdf-align-right">{{ t('pdf.unitPrice') }}</th>
            <th class="pdf-align-right">{{ t('pdf.total') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="product in products" :key="product.id">
          <tr :class="{ 'pdf-row-with-warranty': warrantyLines[product.id] }">
            <td class="pdf-product-name">{{ product.name }}</td>
            <td class="pdf-align-right pdf-table-copy">{{ product.quantity }}</td>
            <td class="pdf-align-right pdf-table-copy">{{ formatCurrency(product.unitPrice) }}</td>
            <td class="pdf-align-right pdf-line-total">
              {{ formatCurrency(Number(product.quantity) * Number(product.unitPrice)) }}
            </td>
          </tr>
          <!-- Its own row across the table, so it stays on one line where the name column is narrow. -->
          <tr v-if="warrantyLines[product.id]" class="pdf-warranty-row">
            <td colspan="4"><span class="pdf-warranty"><img class="pdf-warranty-icon" :src="WARRANTY_ICON_URL" alt="" width="13" height="13" />{{ warrantyLines[product.id] }}</span></td>
          </tr>
          </template>
        </tbody>
      </table>
    </section>

    <section class="pdf-summary">
      <div class="pdf-summary-row">
        <span>{{ t('pdf.subtotal') }}</span>
        <span>{{ formatCurrency(totals.subtotal) }}</span>
      </div>
      <div class="pdf-summary-row">
        <span>{{ t('pdf.deliveryFee') }}</span>
        <span>{{ formatCurrency(totals.deliveryFee) }}</span>
      </div>
      <div class="pdf-summary-row">
        <span>{{ t('pdf.discount') }}</span>
        <span>{{ formatCurrency(totals.discount) }}</span>
      </div>
      <div class="pdf-summary-total">
        <span>{{ t('pdf.finalTotal') }}</span>
        <span>{{ formatCurrency(totals.finalTotal) }}</span>
      </div>
    </section>

    <ReceiptFooter :notes="customerInfo.notes" :warranty-terms="printedWarrantyTerms" />
  </article>
</template>

<style scoped>
.pdf-receipt {
  padding: 48px;
  background: #ffffff;
  color: #0f172a;
  font-family: 'Kantumruy Pro', 'Khmer OS', Inter, Arial, Helvetica, sans-serif;
  text-align: left;
}

.pdf-customer-grid {
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 32px;
}

.pdf-section-title {
  margin: 32px 0 0 0;
  color: #854836;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  line-height: 1.3;
  text-transform: uppercase;
}

.pdf-customer-name {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin: 12px 0 0;
  color: #000000;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.45;
  width: 100%;
}

.pdf-label {
  color: #475569;
  font-size: 14px;
  line-height: 1.45;
  min-width: 160px;
  display: inline-block;
}

.pdf-customer-info {
  display: block;
  margin-left: auto;
}

.pdf-copy {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin: 4px 0 0;
  color: #475569;
  font-size: 14px;
  line-height: 1.45;
  width: 100%;
}

.pdf-delivery-box {
  padding: 16px;
  border: 1px solid #eadfce;
  border-radius: 8px;
  background: #fff8ed;
}

.pdf-delivery-label {
  margin: 12px 0 0;
  color: #475569;
  font-size: 14px;
  line-height: 1.45;
}

.pdf-delivery-fee {
  margin: 0;
  color: #854836;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.45;
}

.pdf-table-wrap {
  margin-top: 32px;
}

.pdf-table {
  width: 100%;
  border-collapse: collapse;
}

.pdf-table th {
  padding: 12px 16px;
  border-bottom: 2px solid #ffb22c;
  color: #854836;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.3;
  text-align: left;
  text-transform: uppercase;
}

.pdf-table th:first-child {
  padding-left: 0;
}

.pdf-table th:last-child {
  padding-right: 0;
}

.pdf-table td {
  padding: 16px;
  border-bottom: 1px solid #f1f5f9;
  font-size: 14px;
  line-height: 1.45;
}

.pdf-table td:first-child {
  padding-left: 0;
}

.pdf-table td:last-child {
  padding-right: 0;
}

.pdf-align-right {
  text-align: right !important;
}

.pdf-product-name {
  max-width: 290px;
  color: #000000;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.pdf-table-copy {
  color: #334155;
}

/* A product with a warranty: its warranty line is the next row, 4px below the name, and the two
   rows share one bottom border. */
.pdf-table .pdf-row-with-warranty td {
  padding-bottom: 0;
  border-bottom: 0;
}

.pdf-table .pdf-warranty-row td {
  padding-top: 4px;
}

.pdf-warranty {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  color: #854836;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
}

/* Centred on the first line: (12px × 1.4 − 13px) / 2. */
.pdf-warranty-icon {
  flex-shrink: 0;
  width: 13px;
  height: 13px;
  margin-top: 1.9px;
}

.pdf-line-total {
  color: #000000;
  font-weight: 600;
}

.pdf-summary {
  width: 288px;
  margin-top: 32px;
  margin-left: auto;
}

.pdf-summary-row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-top: 12px;
  color: #475569;
  font-size: 14px;
  line-height: 1.45;
}

.pdf-summary-total {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 2px solid #ffb22c;
  color: #000000;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.3;
}
</style>
