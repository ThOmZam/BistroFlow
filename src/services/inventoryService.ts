import { 
  collection, 
  doc, 
  runTransaction, 
  getDocs,
  updateDoc
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { MenuItem, Ingredient, ExtraOption } from '../types';
import { getEffectiveRecipeForVariant } from '../lib/stockUtils';

const warnedMissingMenuIds = new Set<string>();

const normalizeLookupName = (val: string) =>
  val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();

export const inventoryService = {
  /**
   * Deduct ingredients from inventory based on order items, including extras.
   * Reads all required documents prior to writing to adhere strictly to Firestore transaction rules.
   */
  async deductIngredients(
    menuItemId: string, 
    quantity: number, 
    excludedIngredientIds: string[] = [],
    extras: ExtraOption[] = [],
    variantId?: string,
    customOptions?: Array<{ ingredientId?: string; quantity?: number; name?: string }>,
    meta?: { referenceLabel?: string; sessionId?: string; source?: string; itemName?: string }
  ) {
    if (!menuItemId && !meta?.itemName && (!extras || extras.length === 0) && (!customOptions || customOptions.length === 0)) {
      return;
    }

    try {
      // Fetch all inventory items first to allow matching extras by ingredient name if ingredientId is unassigned
      const inventorySnap = await getDocs(collection(db, 'inventory'));
      const allIngredients = inventorySnap.docs.map(d => ({ id: d.id, ...d.data() } as Ingredient));

      let fallbackMenuItem: MenuItem | null = null;
      let resolvedMenuId = menuItemId;

      await runTransaction(db, async (transaction) => {
        let menuItem: MenuItem | null = null;

        if (menuItemId) {
          const menuItemDoc = await transaction.get(doc(db, 'menu', menuItemId));
          if (menuItemDoc.exists()) {
            menuItem = { id: menuItemDoc.id, ...menuItemDoc.data() } as MenuItem;
          }
        }

        // Fallback if menuItemId came from a legacy/deleted menu doc: try matching by itemName
        if (!menuItem && meta?.itemName) {
          if (!fallbackMenuItem) {
            const menuSnap = await getDocs(collection(db, 'menu'));
            const targetNorm = normalizeLookupName(meta.itemName);
            const matchedDoc = menuSnap.docs.find(d => {
              const dName = (d.data() as MenuItem)?.name || '';
              return normalizeLookupName(dName) === targetNorm;
            });
            if (matchedDoc) {
              fallbackMenuItem = { id: matchedDoc.id, ...matchedDoc.data() } as MenuItem;
              resolvedMenuId = matchedDoc.id;
            }
          }
          menuItem = fallbackMenuItem;
        }

        const deductionsMap = new Map<string, number>(); // ingredientId -> total quantity to deduct
        const matchedVariant = menuItem?.variants?.find(v => v.id === variantId);

        if (menuItem) {
          // A) Process Recipe (Supports base recipe, variant replace recipe, or variant add-on recipe)
          const activeRecipe = getEffectiveRecipeForVariant(menuItem, matchedVariant);

          if (activeRecipe && Array.isArray(activeRecipe)) {
            for (const recipeItem of activeRecipe) {
              if (excludedIngredientIds.includes(recipeItem.ingredientId)) {
                // Skip stock deduction for this ingredient because it was deselected/excluded
                continue;
              }
              const currentQty = deductionsMap.get(recipeItem.ingredientId) || 0;
              deductionsMap.set(recipeItem.ingredientId, currentQty + (recipeItem.quantity * quantity));
            }
          }

          // A.1) Fallback ONLY if the variant did not explicitly configure its own recipe and mentions an ingredient by name
          if (matchedVariant && matchedVariant.name && (!matchedVariant.recipe || matchedVariant.recipe.length === 0)) {
            const vNameLower = matchedVariant.name.toLowerCase();
            const matchedIng = allIngredients.find(ing => 
              vNameLower.includes(ing.name.toLowerCase()) || 
              ing.name.toLowerCase().includes(vNameLower.replace(/^(con|de|en|y)\s+/i, '').trim())
            );
            if (matchedIng && !deductionsMap.has(matchedIng.id)) {
              const currentQty = deductionsMap.get(matchedIng.id) || 0;
              const defaultQty = matchedIng.unit === 'kg' ? 0.15 : 1;
              deductionsMap.set(matchedIng.id, currentQty + (defaultQty * quantity));
            }
          }

          // A.2) Process Combo items: deduct both child menu item recipes AND direct inventory matches (e.g. drinks, bottles)
          if (menuItem.isCombo && menuItem.comboItems && Array.isArray(menuItem.comboItems)) {
            for (const ci of menuItem.comboItems) {
              const comboItemQty = (ci.quantity || 1) * quantity;
              let deductedFromRecipe = false;

              if (ci.menuItemId && ci.menuItemId !== resolvedMenuId) {
                const childDoc = await transaction.get(doc(db, 'menu', ci.menuItemId));
                if (childDoc.exists()) {
                  const childItem = childDoc.data() as MenuItem;
                  if (childItem.recipe && Array.isArray(childItem.recipe) && childItem.recipe.length > 0) {
                    for (const rItem of childItem.recipe) {
                      if (excludedIngredientIds.includes(rItem.ingredientId)) continue;
                      const currentQty = deductionsMap.get(rItem.ingredientId) || 0;
                      deductionsMap.set(rItem.ingredientId, currentQty + (rItem.quantity * comboItemQty));
                      deductedFromRecipe = true;
                    }
                  }
                }
              }

              if (!deductedFromRecipe) {
                const matchedDirect = allIngredients.find(ing => 
                  ing.name.toLowerCase().trim() === ci.name.toLowerCase().trim() ||
                  ci.name.toLowerCase().includes(ing.name.toLowerCase().trim())
                );
                if (matchedDirect) {
                  const currentQty = deductionsMap.get(matchedDirect.id) || 0;
                  deductionsMap.set(matchedDirect.id, currentQty + comboItemQty);
                }
              }
            }
          }
        } else {
          // Legacy/deleted menuItemId: log at debug level once per missing ID so console/warnings don't flood
          if (menuItemId && !warnedMissingMenuIds.has(menuItemId)) {
            warnedMissingMenuIds.add(menuItemId);
            console.debug(`Menu item ${menuItemId} not found in catalog during inventory deduction.`);
          }
        }

        // B) Process Extras / Adicionales
        if (extras && Array.isArray(extras) && extras.length > 0) {
          for (const extra of extras) {
            let matchedIngId: string | undefined = extra.ingredientId;

            // If no explicit ingredientId on extra, search inventory by name
            if (!matchedIngId && extra.name) {
              const extraNameClean = extra.name.toLowerCase().replace(/^(extra|adicional|sin)\s+/i, '').trim();
              const matchedIng = allIngredients.find(ing => {
                const ingNameClean = ing.name.toLowerCase().trim();
                return ingNameClean === extraNameClean || 
                       extra.name.toLowerCase().includes(ingNameClean) ||
                       ingNameClean.includes(extraNameClean);
              });

              if (matchedIng) {
                matchedIngId = matchedIng.id;
              }
            }

            if (matchedIngId) {
              const extraQty = (extra.quantity || 1) * quantity;
              const currentQty = deductionsMap.get(matchedIngId) || 0;
              deductionsMap.set(matchedIngId, currentQty + extraQty);
            }
          }
        }

        // C) Process Custom Options (Platos Armables - e.g. 2 proteínas a elección)
        if (customOptions && Array.isArray(customOptions) && customOptions.length > 0) {
          for (const opt of customOptions) {
            let matchedIngId: string | undefined = opt.ingredientId;

            // Fallback: match by ingredient name if unlinked
            if (!matchedIngId && opt.name) {
              const optNameClean = opt.name.toLowerCase().replace(/^(con|extra|de|en|y)\s+/i, '').trim();
              const matchedIng = allIngredients.find(ing => {
                const ingNameClean = ing.name.toLowerCase().trim();
                return ingNameClean === optNameClean ||
                       opt.name.toLowerCase().includes(ingNameClean) ||
                       ingNameClean.includes(optNameClean);
              });
              if (matchedIng) {
                matchedIngId = matchedIng.id;
              }
            }

            if (matchedIngId) {
              const optQty = (opt.quantity || 1) * quantity;
              const currentQty = deductionsMap.get(matchedIngId) || 0;
              deductionsMap.set(matchedIngId, currentQty + optQty);
            }
          }
        }

        if (deductionsMap.size === 0) return;

        // READ ALL Ingredient Docs in Transaction BEFORE ANY WRITES
        const ingredientDocsMap = new Map<string, { ref: any; currentStock: number; name: string; unit: string; cost: number }>();
        for (const [ingredientId] of deductionsMap.entries()) {
          const ingRef = doc(db, 'inventory', ingredientId);
          const ingDoc = await transaction.get(ingRef);
          if (ingDoc.exists()) {
            const data = ingDoc.data() as Ingredient;
            ingredientDocsMap.set(ingredientId, {
              ref: ingRef,
              currentStock: Number(data.stock || 0),
              name: data.name || 'Insumo',
              unit: data.unit || 'und',
              cost: Number(data.cost || 0)
            });
          }
        }

        // WRITE ALL Updates + Kardex Traceability Records atomically
        const nowIso = new Date().toISOString();
        const baseDisplayName = menuItem?.name || meta?.itemName || 'Platillo';
        const dishLabel = matchedVariant?.name
          ? `${quantity}x ${baseDisplayName} (${matchedVariant.name})`
          : `${quantity}x ${baseDisplayName}`;
        const defaultRefLabel = meta?.referenceLabel || `Venta / Consumo: ${dishLabel}`;

        for (const [ingredientId, deductQty] of deductionsMap.entries()) {
          const ingData = ingredientDocsMap.get(ingredientId);
          if (ingData) {
            const roundedDeduct = Math.round(deductQty * 10000) / 10000;
            const prevStock = Math.round(ingData.currentStock * 10000) / 10000;
            const newStock = Math.max(0, Math.round((prevStock - roundedDeduct) * 10000) / 10000);
            const actualDelta = Math.round((newStock - prevStock) * 10000) / 10000;
            const totalCost = Math.round(Math.abs(actualDelta) * ingData.cost * 10000) / 10000;

            transaction.update(ingData.ref, { stock: newStock });

            const kardexRef = doc(collection(db, 'inventory_kardex'));
            transaction.set(kardexRef, {
              ingredientId,
              ingredientName: ingData.name,
              unit: ingData.unit,
              type: 'sale',
              quantityDelta: actualDelta !== 0 ? actualDelta : -roundedDeduct,
              previousStock: prevStock,
              newStock,
              unitCost: ingData.cost,
              totalCost,
              referenceLabel: defaultRefLabel,
              menuItemId: resolvedMenuId || menuItemId,
              menuItemName: baseDisplayName,
              ...(meta?.sessionId ? { sessionId: meta.sessionId } : {}),
              ...(meta?.source ? { source: meta.source } : {}),
              timestamp: nowIso
            });
          }
        }
      });
    } catch (error) {
      console.error('Error deducting ingredients and extras:', error);
      handleFirestoreError(error, OperationType.WRITE, 'inventory');
    }
  },

  /**
   * Cancels all non-cancelled orders in a session and atomically restores inventory
   * (with Kardex traceability) for any order whose stock was already deducted.
   */
  async restoreSessionOrdersAndInventory(
    sessionId: string,
    accountIdsInput?: string[],
    referenceLabel: string = 'Anulación de comanda / pedido'
  ): Promise<{ cancelledOrders: number; restoredOrders: number; restoredIngredientsCount: number }> {
    if (!sessionId) return { cancelledOrders: 0, restoredOrders: 0, restoredIngredientsCount: 0 };

    const accountIds = Array.from(
      new Set([...(accountIdsInput || []), 'default'])
    );

    const [inventorySnap, menuSnap] = await Promise.all([
      getDocs(collection(db, 'inventory')),
      getDocs(collection(db, 'menu'))
    ]);
    const allIngredients = inventorySnap.docs.map(d => ({ id: d.id, ...d.data() } as Ingredient));
    const menuById = new Map<string, MenuItem>();
    const menuByNormName = new Map<string, MenuItem>();
    menuSnap.docs.forEach(d => {
      const m = { id: d.id, ...d.data() } as MenuItem;
      menuById.set(m.id, m);
      if (m.name) menuByNormName.set(normalizeLookupName(m.name), m);
    });

    let cancelledOrders = 0;
    let restoredOrders = 0;
    const restoredIngredientIds = new Set<string>();

    for (const accId of accountIds) {
      const ordersSnap = await getDocs(collection(db, 'sessions', sessionId, 'accounts', accId, 'orders')).catch(() => null);
      if (!ordersSnap || ordersSnap.empty) continue;

      for (const orderDoc of ordersSnap.docs) {
        const orderData = orderDoc.data() as any;
        if (orderData.status === 'cancelled' && (!orderData.inventoryDeducted || orderData.inventoryRestored)) {
          continue;
        }

        const orderRef = doc(db, 'sessions', sessionId, 'accounts', accId, 'orders', orderDoc.id);
        const shouldRestoreStock = Boolean(orderData.inventoryDeducted) && !orderData.inventoryRestored;

        if (!shouldRestoreStock) {
          await updateDoc(orderRef, { status: 'cancelled' }).catch(() => {});
          cancelledOrders += 1;
          continue;
        }

        const qty = Number(orderData.quantity || 1);
        const menuItemId = orderData.menuItemId || '';
        const itemName = orderData.itemName || orderData.menuItem?.name || '';
        const excludedIngredientIds: string[] = Array.isArray(orderData.excludedIngredientIds)
          ? orderData.excludedIngredientIds
          : [];
        const extras: ExtraOption[] = Array.isArray(orderData.extras) ? orderData.extras : [];
        const variantId: string | undefined = orderData.variantId;
        const customOptions: Array<{ ingredientId?: string; quantity?: number; name?: string }> =
          Array.isArray(orderData.customOptions) ? orderData.customOptions : [];

        const menuItem =
          (menuItemId ? menuById.get(menuItemId) : undefined) ||
          (itemName ? menuByNormName.get(normalizeLookupName(itemName)) : undefined) ||
          null;

        const restorationsMap = new Map<string, number>();
        const matchedVariant = menuItem?.variants?.find(v => v.id === variantId);

        if (menuItem) {
          const activeRecipe = getEffectiveRecipeForVariant(menuItem, matchedVariant);
          if (activeRecipe && Array.isArray(activeRecipe)) {
            for (const ri of activeRecipe) {
              if (excludedIngredientIds.includes(ri.ingredientId)) continue;
              restorationsMap.set(ri.ingredientId, (restorationsMap.get(ri.ingredientId) || 0) + ri.quantity * qty);
            }
          }

          if (matchedVariant && matchedVariant.name && (!matchedVariant.recipe || matchedVariant.recipe.length === 0)) {
            const vNameLower = matchedVariant.name.toLowerCase();
            const matchedIng = allIngredients.find(
              ing =>
                vNameLower.includes(ing.name.toLowerCase()) ||
                ing.name.toLowerCase().includes(vNameLower.replace(/^(con|de|en|y)\s+/i, '').trim())
            );
            if (matchedIng && !restorationsMap.has(matchedIng.id)) {
              const defaultQty = matchedIng.unit === 'kg' ? 0.15 : 1;
              restorationsMap.set(matchedIng.id, (restorationsMap.get(matchedIng.id) || 0) + defaultQty * qty);
            }
          }

          if (menuItem.isCombo && Array.isArray(menuItem.comboItems)) {
            for (const ci of menuItem.comboItems) {
              const comboItemQty = (ci.quantity || 1) * qty;
              let restoredFromRecipe = false;
              const childItem = ci.menuItemId && ci.menuItemId !== menuItem.id ? menuById.get(ci.menuItemId) : undefined;
              if (childItem?.recipe && Array.isArray(childItem.recipe) && childItem.recipe.length > 0) {
                for (const rItem of childItem.recipe) {
                  if (excludedIngredientIds.includes(rItem.ingredientId)) continue;
                  restorationsMap.set(rItem.ingredientId, (restorationsMap.get(rItem.ingredientId) || 0) + rItem.quantity * comboItemQty);
                  restoredFromRecipe = true;
                }
              }
              if (!restoredFromRecipe) {
                const matchedDirect = allIngredients.find(
                  ing =>
                    ing.name.toLowerCase().trim() === ci.name.toLowerCase().trim() ||
                    ci.name.toLowerCase().includes(ing.name.toLowerCase().trim())
                );
                if (matchedDirect) {
                  restorationsMap.set(matchedDirect.id, (restorationsMap.get(matchedDirect.id) || 0) + comboItemQty);
                }
              }
            }
          }
        }

        for (const extra of extras) {
          let matchedIngId: string | undefined = extra.ingredientId;
          if (!matchedIngId && extra.name) {
            const extraNameClean = extra.name.toLowerCase().replace(/^(extra|adicional|sin)\s+/i, '').trim();
            const matchedIng = allIngredients.find(ing => {
              const ingNameClean = ing.name.toLowerCase().trim();
              return (
                ingNameClean === extraNameClean ||
                extra.name.toLowerCase().includes(ingNameClean) ||
                ingNameClean.includes(extraNameClean)
              );
            });
            if (matchedIng) matchedIngId = matchedIng.id;
          }
          if (matchedIngId) {
            const extraQty = (extra.quantity || 1) * qty;
            restorationsMap.set(matchedIngId, (restorationsMap.get(matchedIngId) || 0) + extraQty);
          }
        }

        for (const opt of customOptions) {
          let matchedIngId: string | undefined = opt.ingredientId;
          if (!matchedIngId && opt.name) {
            const optNameClean = opt.name.toLowerCase().replace(/^(con|extra|de|en|y)\s+/i, '').trim();
            const matchedIng = allIngredients.find(ing => {
              const ingNameClean = ing.name.toLowerCase().trim();
              return (
                ingNameClean === optNameClean ||
                opt.name!.toLowerCase().includes(ingNameClean) ||
                ingNameClean.includes(optNameClean)
              );
            });
            if (matchedIng) matchedIngId = matchedIng.id;
          }
          if (matchedIngId) {
            const optQty = (opt.quantity || 1) * qty;
            restorationsMap.set(matchedIngId, (restorationsMap.get(matchedIngId) || 0) + optQty);
          }
        }

        await runTransaction(db, async (transaction) => {
          const freshOrder = await transaction.get(orderRef);
          if (!freshOrder.exists()) return;
          const freshData = freshOrder.data() as any;
          if (freshData.inventoryRestored) {
            if (freshData.status !== 'cancelled') {
              transaction.update(orderRef, { status: 'cancelled' });
            }
            return;
          }

          const ingDocs = new Map<string, { ref: any; stock: number; name: string; unit: string; cost: number }>();
          for (const [ingId] of restorationsMap.entries()) {
            const ingRef = doc(db, 'inventory', ingId);
            const ingSnap = await transaction.get(ingRef);
            if (ingSnap.exists()) {
              const d = ingSnap.data() as Ingredient;
              ingDocs.set(ingId, {
                ref: ingRef,
                stock: Number(d.stock || 0),
                name: d.name || 'Insumo',
                unit: d.unit || 'und',
                cost: Number(d.cost || 0)
              });
            }
          }

          const nowIso = new Date().toISOString();
          const dishLabel = matchedVariant?.name
            ? `${qty}x ${menuItem?.name || itemName || 'Platillo'} (${matchedVariant.name})`
            : `${qty}x ${menuItem?.name || itemName || 'Platillo'}`;

          for (const [ingId, restoreQty] of restorationsMap.entries()) {
            const info = ingDocs.get(ingId);
            if (!info || restoreQty <= 0) continue;
            const roundedRestore = Math.round(restoreQty * 10000) / 10000;
            const prevStock = Math.round(info.stock * 10000) / 10000;
            const newStock = Math.round((prevStock + roundedRestore) * 10000) / 10000;
            transaction.update(info.ref, { stock: newStock });
            transaction.set(doc(collection(db, 'inventory_kardex')), {
              ingredientId: ingId,
              ingredientName: info.name,
              unit: info.unit,
              type: 'sale_reversal',
              quantityDelta: roundedRestore,
              previousStock: prevStock,
              newStock,
              unitCost: info.cost,
              totalCost: Math.round(roundedRestore * info.cost * 10000) / 10000,
              referenceLabel: `${referenceLabel}: ${dishLabel}`,
              menuItemId: menuItem?.id || menuItemId,
              menuItemName: menuItem?.name || itemName || 'Platillo',
              sessionId,
              timestamp: nowIso
            });
          }

          transaction.update(orderRef, {
            status: 'cancelled',
            inventoryRestored: true,
            restoredAt: nowIso
          });
          for (const [ingId, restoreQty] of restorationsMap.entries()) {
            const info = ingDocs.get(ingId);
            if (!info || restoreQty <= 0) continue;
            restoredIngredientIds.add(ingId);
          }
        });

        cancelledOrders += 1;
        restoredOrders += 1;
      }
    }

    return { cancelledOrders, restoredOrders, restoredIngredientsCount: restoredIngredientIds.size };
  }
};
