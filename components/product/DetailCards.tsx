import React, { useEffect, useMemo, useState } from "react";
import { View, StyleSheet, TouchableOpacity, LayoutAnimation, Platform, UIManager } from "react-native";
import { Text } from "../ui/AppText";
import { Ionicons } from "@expo/vector-icons";
import { AppColors } from "../../constants/colors";
import { useTranslation } from "react-i18next";
import { useTheme } from "../../context/ThemeContext";
import { useRouter } from "expo-router";
import { getAdditiveInfo } from "../../constants/additives";
import FullIngredientsSheet from "./FullIngredientsSheet";
import { getScoreColor, formatScore } from "../../lib/scoreLevel";
import type { IngredientQualityItem, NsComponent, ProductScore } from "../../lib/engine";
import { COMPONENT_NUTRIENT, missingNutrientNames } from "../../lib/engine/display";

if (Platform.OS === 'android') {
    if (UIManager.setLayoutAnimationEnabledExperimental) {
        UIManager.setLayoutAnimationEnabledExperimental(true);
    }
}

interface DetailCardsProps {
    data: any;
    additives?: any[]; // zenginleştirilmiş katkılar (verilmezse data.details.additives)
    /** Ürün puanının dökümü: verilirse "Puan nasıl hesaplandı" kartı çizilir. */
    score?: ProductScore;
    /** İçerik başına işaretlenme nedenleri: verilirse çipler dokunulabilir olur. */
    ingredientNotes?: string[][];
    /** Etiketteki alerjen beyanları (çevrilmiş adlar): içindekiler kartında ayrı satırlarda gösterilir. */
    statements?: { contains: string[]; mayContain: string[] };
    /** "g" ya da "ml": besin değerlerinin 100 birimlik tabanı. */
    unit?: string;
    /** Besin tablosu okunmadıysa dökümdeki "Besin tablosunu ekle" bağlantısı bunu çağırır. */
    onAddTable?: () => void;
    tableBusy?: boolean;
    /** Dışarıdan bir kartı açmak için: `n` her değiştiğinde `key` kartı açılır. */
    focusSection?: { key: string; n: number };
}

export default function DetailCards({ data, additives, score, ingredientNotes, statements, unit = "g", onAddTable, tableBusy = false, focusSection }: DetailCardsProps) {
    const { t } = useTranslation();
    const router = useRouter();
    const { colors, isDark } = useTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    if (!data || !data.details) return null;

    const [expandedSection, setExpandedSection] = useState<string | null>("ingredients");
    const [showFullIngredients, setShowFullIngredients] = useState(false);
    const [selectedIng, setSelectedIng] = useState<number | null>(null);
    useEffect(() => {
        if (!focusSection || focusSection.n === 0) return;
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpandedSection(focusSection.key);
    }, [focusSection?.n]);

    // Döküm satırı: bileşenin girdisi ve aldığı puan. Sayılar motordan gelir, burada hesap yapılmaz.
    const round1 = (v: number) => Math.round(v * 10) / 10;
    // Tahmini değerin başına "~" konur, ölçülmüş gibi görünmez. Tablo okunduysa yalnız tabloda olmayan değer tahmindir.
    const table = score?.table;
    const tilde = (c: NsComponent): string => {
        if (score?.confidence !== "estimated") return "";
        if (!table || table.state === "none") return "~";
        const key = COMPONENT_NUTRIENT[c.key];
        return key && table.missing.includes(key) ? "~" : "";
    };
    const missingNames = missingNutrientNames(table?.missing ?? [], t);
    const componentValue = (c: NsComponent): string => {
        const approx = tilde(c);
        if (c.key === "sweetener") return c.value ? t("engine.score.present") : "-";
        if (c.key === "energy" || c.key === "satEnergy") return `${approx}${Math.round(c.value / 4.184)} kcal`;
        if (c.key === "fruitVeg" || c.key === "satRatio") return `${approx}%${Math.round(c.value)}`;
        return `${approx}${round1(c.value)} g`;
    };
    // İçerik kalitesinden puan düşüren bulgunun satır metni.
    const itemLabel = (it: IngredientQualityItem): string => {
        const list = it.evidence.length ? `: ${it.evidence.join(", ")}` : "";
        if (it.key === "processing") {
            return (it.nova === 4 ? t("engine.score.processing_4") : it.nova === 3 ? t("engine.score.processing_3") : t("engine.score.processing_unknown")) + list;
        }
        if (it.key === "addedSugar") return t("engine.score.added_sugar", { position: it.position ?? 1 }) + list;
        if (it.key === "additives") return t("engine.score.additives", { items: it.evidence.join(", ") });
        return t("engine.score.trans") + list;
    };
    const renderComponent = (c: NsComponent, i: number) => {
        const active = c.counted && c.points > 0;
        const color = !active ? colors.gray[400] : c.kind === "neg" ? colors.error : colors.success;
        return (
            <View key={`${c.key}-${i}`} style={styles.scoreRow}>
                <Text style={styles.scoreLabel} numberOfLines={1}>{t(`engine.score.${c.key}`)}</Text>
                <Text style={styles.scoreValue} numberOfLines={1}>{componentValue(c)}</Text>
                <Text style={[styles.scorePoints, { color }]} numberOfLines={1}>
                    {c.counted ? `${c.kind === "neg" ? "-" : "+"}${c.points}/${c.max}` : t("engine.score.not_counted")}
                </Text>
            </View>
        );
    };
    const renderAdjust = (label: string, value: number, key: string) => (
        <View key={key} style={styles.scoreRow}>
            <Text style={[styles.scoreLabel, { flex: 1 }]} numberOfLines={2}>{label}</Text>
            <Text style={[styles.scorePoints, { color: value < 0 ? colors.error : colors.gray[500] }]}>{value > 0 ? `+${value}` : value}</Text>
        </View>
    );
    const fullIngredientsText = data.details?.ingredients_full_text || "";

    const rawAdditives = additives ?? data.details?.additives ?? [];

    const validAdditives = rawAdditives.filter((item: any) => {
        const name = item.name ? item.name.toLowerCase() : "";
        return name !== "yok" && name !== "none" && name !== "n/a" && name !== "";
    });

    const toggleSection = (section: string) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpandedSection(expandedSection === section ? null : section);
    };

    const renderHeader = (title: string, icon: any, sectionKey: string, badgeCount?: number) => (
        <TouchableOpacity
            style={[styles.cardHeader, expandedSection === sectionKey && styles.cardHeaderActive]}
            onPress={() => toggleSection(sectionKey)}
            activeOpacity={0.7}
        >
            <View style={styles.headerLeft}>
                <View style={[styles.iconBox, expandedSection === sectionKey && styles.iconBoxActive]}>
                    <Ionicons name={icon} size={20} color={expandedSection === sectionKey ? colors.white : colors.primary} />
                </View>
                <Text style={[styles.headerTitle, expandedSection === sectionKey && styles.headerTitleActive]}>{title}</Text>
                {badgeCount ? (
                    <View style={styles.badge}>
                        <Text style={styles.badgeText}>{badgeCount}</Text>
                    </View>
                ) : null}
            </View>
            <Ionicons
                name={expandedSection === sectionKey ? "chevron-up" : "chevron-down"}
                size={20}
                color={colors.gray[400]}
            />
        </TouchableOpacity>
    );

    return (
        <View style={styles.container}>

            {/* PUAN DÖKÜMÜ: hangi kalem kaç puan götürdü, hangisi geri aldı */}
            {score && (
                <View style={styles.card}>
                    {renderHeader(t("engine.score.title"), "calculator", "score")}
                    {expandedSection === "score" && (
                        <View style={styles.cardBody}>
                            {score.kind === "supplement" ? (
                                <View style={styles.infoBox}>
                                    <Text upper style={styles.infoLabel}>{t("results.badges.supplement")}</Text>
                                    <Text style={styles.infoDesc}>{t("engine.score.supplement")}</Text>
                                    {score.supplementEvidence.length > 0 ? (
                                        <Text style={[styles.infoDesc, { marginTop: 6 }]}>
                                            {t("engine.score.supplement_evidence", { text: score.supplementEvidence.map((e) => `"${e}"`).join(" + ") })}
                                        </Text>
                                    ) : (
                                        <Text style={[styles.infoDesc, { marginTop: 6 }]}>{t("engine.score.supplement_override")}</Text>
                                    )}
                                </View>
                            ) : score.confidence === "legacy" ? (
                                <View style={styles.infoBox}>
                                    <Text style={styles.infoDesc}>{t("engine.score.legacy")}</Text>
                                </View>
                            ) : (
                                <>
                                    <Text style={[styles.infoDesc, { marginTop: 12 }]}>
                                        {t("engine.score.formula", { n: Math.round(score.weights.nutrition * 100), i: Math.round(score.weights.ingredient * 100) })}
                                    </Text>

                                    {/* 1. BESLENME NİTELİĞİ */}
                                    <View style={styles.infoBox}>
                                        <View style={styles.partHead}>
                                            <Text upper style={styles.infoLabel}>{t("engine.score.nutrition_title")}</Text>
                                            <Text style={[styles.partValue, { color: getScoreColor(score.parts.nutrition) }]}>{formatScore(score.parts.nutrition)}</Text>
                                        </View>
                                        {score.nutriscore ? (
                                            <Text style={styles.infoDesc}>{t("engine.score.nutrition_sub", { unit, grade: score.nutriscore.grade })}</Text>
                                        ) : null}
                                        <Text style={styles.infoDesc}>
                                            {score.confidence === "unknown"
                                                ? (score.table.fromLabel && score.table.absent.length > 0
                                                    ? t("engine.score.nutrition_partial_none", { unit, items: missingNutrientNames(score.table.absent, t) })
                                                    : t("engine.score.nutrition_none"))
                                                : score.confidence !== "estimated"
                                                    ? t(`engine.score.source_${score.dataSource}`, { unit })
                                                    : score.table.state === "none"
                                                        ? t("engine.score.nutrition_estimated")
                                                        : t(score.table.fromLabel ? "engine.score.nutrition_partial_label" : "engine.score.nutrition_partial_off", { unit, items: missingNames })}
                                        </Text>
                                        {score.nutriscore && score.nutriscore.group !== "general" && score.nutriscore.group !== "water" && (
                                            <Text style={styles.infoDesc}>{t(`engine.score.group_${score.nutriscore.group}`)}</Text>
                                        )}
                                        {!!onAddTable && (score.confidence === "estimated" || score.confidence === "unknown") && (
                                            <>
                                                <TouchableOpacity style={styles.fullIngBtn} onPress={onAddTable} disabled={tableBusy} activeOpacity={0.7}>
                                                    <Ionicons name="camera-outline" size={15} color={colors.primary} />
                                                    <Text style={styles.fullIngBtnText}>{tableBusy ? t("results.hero.reading") : t(score.table.fromLabel ? "engine.score.replace_table" : "engine.score.add_table")}</Text>
                                                </TouchableOpacity>
                                                <Text style={[styles.infoDesc, { marginTop: 4 }]}>{t(score.table.fromLabel ? "engine.score.replace_table_hint" : "engine.score.add_table_hint")}</Text>
                                            </>
                                        )}
                                    </View>
                                    {score.nutriscore && score.nutriscore.components.some((c) => c.kind === "neg") && (
                                        <>
                                            <Text upper style={[styles.subTitle, { color: colors.error }]}>{t("engine.score.minus")}</Text>
                                            {score.nutriscore.components.filter((c) => c.kind === "neg").map(renderComponent)}
                                            <View style={{ height: 12 }} />
                                            <Text upper style={[styles.subTitle, { color: colors.success }]}>{t("engine.score.plus")}</Text>
                                            {score.nutriscore.components.filter((c) => c.kind === "pos").map(renderComponent)}
                                        </>
                                    )}
                                    <View style={styles.divider} />

                                    {/* 2. İÇERİK KALİTESİ */}
                                    <View style={[styles.infoBox, { marginTop: 0 }]}>
                                        <View style={styles.partHead}>
                                            <Text upper style={styles.infoLabel}>{t("engine.score.ingredient_title")}</Text>
                                            <Text style={[styles.partValue, { color: getScoreColor(score.parts.ingredient) }]}>{formatScore(score.parts.ingredient)}</Text>
                                        </View>
                                        <Text style={styles.infoDesc}>{t("engine.score.ingredient_sub")}</Text>
                                    </View>
                                    {score.ingredient.items.length === 0 ? (
                                        <View style={styles.bulletRow}>
                                            <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                                            <Text style={styles.bulletText}>{t("engine.score.ingredient_clean")}</Text>
                                        </View>
                                    ) : (
                                        score.ingredient.items.map((it) => renderAdjust(itemLabel(it), it.points, it.key))
                                    )}
                                    <View style={styles.divider} />

                                    {/* SONUÇ: iki bölümün ağırlıklı ortalaması */}
                                    <View style={styles.scoreRow}>
                                        <Text style={[styles.scoreLabel, { flex: 1 }]}>
                                            {t("engine.score.weighted", { label: t("engine.score.nutrition_title"), w: Math.round(score.weights.nutrition * 100) })}
                                        </Text>
                                        <Text style={[styles.scorePoints, { color: colors.gray[600] }]}>{formatScore(score.parts.nutrition)}</Text>
                                    </View>
                                    <View style={styles.scoreRow}>
                                        <Text style={[styles.scoreLabel, { flex: 1 }]}>
                                            {t("engine.score.weighted", { label: t("engine.score.ingredient_title"), w: Math.round(score.weights.ingredient * 100) })}
                                        </Text>
                                        <Text style={[styles.scorePoints, { color: colors.gray[600] }]}>{formatScore(score.parts.ingredient)}</Text>
                                    </View>
                                    <View style={styles.scoreRow}>
                                        <Text style={[styles.scoreLabel, { flex: 1, fontWeight: '800', color: colors.secondary }]}>{t("engine.score.final")}</Text>
                                        <Text style={[styles.scorePoints, { fontSize: 15, color: getScoreColor(score.score) }]}>{formatScore(score.score)}/100</Text>
                                    </View>
                                </>
                            )}
                        </View>
                    )}
                </View>
            )}

            {/* INGREDIENTS KISMI */}
            <View style={styles.card}>
                {renderHeader(t("results.ingredients"), "list", "ingredients", data.details?.ingredients?.length)}
                {expandedSection === "ingredients" && (
                    <View style={styles.cardBody}>
                        <View style={styles.tagsContainer}>
                            {data.details?.ingredients?.map((ing: any, i: number) => (
                                <TouchableOpacity
                                    key={i}
                                    disabled={!ingredientNotes}
                                    activeOpacity={0.7}
                                    onPress={() => setSelectedIng(selectedIng === i ? null : i)}
                                    style={[
                                    styles.tag,
                                    ing.riskLevel === 'High' ? styles.tagDanger :
                                        ing.riskLevel === 'Medium' ? styles.tagWarning : styles.tagSuccess,
                                    selectedIng === i && styles.tagSelected,
                                ]}>
                                    <Text style={[
                                        styles.tagText,
                                        ing.riskLevel === 'High' ? styles.tagTextDanger :
                                            ing.riskLevel === 'Medium' ? styles.tagTextWarning : styles.tagTextSuccess
                                    ]}>
                                        {ing.display_name || ing.name}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                        {/* Dokunulan içeriğin neden işaretlendiği (ya da bulgu olmadığı) */}
                        {ingredientNotes && selectedIng != null && data.details?.ingredients?.[selectedIng] && (
                            <View style={styles.infoBox}>
                                <Text style={styles.infoValue}>{data.details.ingredients[selectedIng].display_name || data.details.ingredients[selectedIng].name}</Text>
                                {(ingredientNotes[selectedIng]?.length ? ingredientNotes[selectedIng] : [t("engine.ing.none")]).map((note, k) => (
                                    <Text key={k} style={styles.infoDesc}>{note}</Text>
                                ))}
                            </View>
                        )}
                        {!!statements && (statements.contains.length > 0 || statements.mayContain.length > 0) && (
                            <View style={styles.infoBox}>
                                {statements.contains.length > 0 && (
                                    <Text style={styles.infoDesc}>{t("engine.statements.contains", { items: statements.contains.join(", ") })}</Text>
                                )}
                                {statements.mayContain.length > 0 && (
                                    <Text style={styles.infoDesc}>{t("engine.statements.may_contain", { items: statements.mayContain.join(", ") })}</Text>
                                )}
                            </View>
                        )}
                        {!!fullIngredientsText && (
                            <TouchableOpacity style={styles.fullIngBtn} onPress={() => setShowFullIngredients(true)} activeOpacity={0.7}>
                                <Ionicons name="information-circle-outline" size={15} color={colors.primary} />
                                <Text style={styles.fullIngBtnText}>{t("results.ingredients_full.cta")}</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                )}
            </View>

            {/* ADDITIVES KISMI */}
            {validAdditives.length > 0 && (
                <View style={styles.card}>
                    {renderHeader(t("results.additives"), "flask", "additives", validAdditives.length)}
                    {expandedSection === "additives" && (
                        <View style={styles.cardBody}>
                            {validAdditives.map((add: any, i: number) => {
                                const inDict = !!add.code && !!getAdditiveInfo(add.code);
                                const RowComp: any = inDict ? TouchableOpacity : View;
                                const rowProps = inDict
                                    ? { onPress: () => router.push({ pathname: "/(tabs)/encyclopedia", params: { additiveCode: String(add.code) } }), activeOpacity: 0.7 }
                                    : {};
                                return (
                                    <RowComp key={i} style={styles.additiveRow} {...rowProps}>
                                        <View style={[styles.additiveCode, add.risk === 'Hazardous'
                                            ? { backgroundColor: isDark ? "rgba(220,38,38,0.20)" : '#FEF2F2' }
                                            : { backgroundColor: isDark ? "rgba(217,119,6,0.20)" : '#FFFBEB' }]}>
                                            <Text style={[styles.additiveCodeText, add.risk === 'Hazardous' ? { color: colors.error } : { color: colors.warning }]}>{add.code}</Text>
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.additiveName}>{add.name}</Text>
                                            <Text style={styles.additiveDesc}>{add.description}</Text>
                                        </View>
                                        {inDict && <Ionicons name="chevron-forward" size={16} color={colors.gray[400]} />}
                                    </RowComp>
                                );
                            })}
                        </View>
                    )}
                </View>
            )}

            {/* DETAILS KISMI */}
            <View style={styles.card}>
                {renderHeader(t("results.details"), "stats-chart", "nutrition")}
                {expandedSection === "nutrition" && (
                    <View style={styles.cardBody}>
                        <View style={styles.infoBox}>
                            <Text upper style={styles.infoLabel}>{t("results.processingLevel")}</Text>
                            <Text style={styles.infoValue}>{data.details?.processing?.classification || t("common.unknown")}</Text>
                            <Text style={styles.infoDesc}>{data.details?.processing?.description}</Text>
                        </View>

                        <View style={styles.divider} />

                        {data.details?.nutritional_highlights?.pros?.length > 0 && (
                            <>
                                <Text upper style={[styles.subTitle, { color: colors.success }]}>{t("results.pros")}</Text>
                                {data.details.nutritional_highlights.pros.map((pro: string, i: number) => (
                                    <View key={i} style={styles.bulletRow}>
                                        <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                                        <Text style={styles.bulletText}>{pro}</Text>
                                    </View>
                                ))}
                                <View style={{ height: 12 }} />
                            </>
                        )}

                        {/* DÜZELTME: Optional chaining (?.) */}
                        {data.details?.nutritional_highlights?.cons?.length > 0 && (
                            <>
                                <Text upper style={[styles.subTitle, { color: colors.error }]}>{t("results.cons")}</Text>
                                {data.details.nutritional_highlights.cons.map((con: string, i: number) => (
                                    <View key={i} style={styles.bulletRow}>
                                        <Ionicons name="warning" size={16} color={colors.error} />
                                        <Text style={styles.bulletText}>{con}</Text>
                                    </View>
                                ))}
                            </>
                        )}
                    </View>
                )}
            </View>

            <FullIngredientsSheet
                visible={showFullIngredients}
                onClose={() => setShowFullIngredients(false)}
                fullText={fullIngredientsText}
                source={data.details?.ingredients_source}
            />
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    fullIngBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginTop: 12,
        alignSelf: "flex-start",
    },
    fullIngBtnText: {
        fontSize: 13,
        fontWeight: "600",
        color: colors.primary,
    },
    container: {
        paddingHorizontal: 20,
        gap: 16,
    },
    card: {
        backgroundColor: colors.card,
        borderRadius: 20,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.gray[200],
        shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.03, shadowRadius: 3, elevation: 1,
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 16,
        backgroundColor: colors.card,
    },
    cardHeaderActive: {
        backgroundColor: colors.surface,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    iconBox: {
        width: 32,
        height: 32,
        borderRadius: 8,
        backgroundColor: colors.gray[100],
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconBoxActive: {
        backgroundColor: colors.primary,
    },
    headerTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.secondary,
    },
    headerTitleActive: {
        color: colors.primary,
    },
    badge: {
        backgroundColor: colors.gray[200],
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 10,
    },
    badgeText: {
        fontSize: 10,
        fontWeight: '700',
        color: colors.gray[600],
    },
    cardBody: {
        padding: 16,
        paddingTop: 0,
        backgroundColor: colors.surface,
    },
    tagsContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        paddingTop: 12,
    },
    tag: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
    },
    tagText: {
        fontSize: 12,
        fontWeight: '600',
    },
    tagSelected: { borderWidth: 2 },
    partHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
    partValue: { fontSize: 17, fontWeight: '800' },
    scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
    scoreLabel: { flex: 1.3, fontSize: 13, color: colors.gray[600] },
    scoreValue: { flex: 1, fontSize: 12, color: colors.gray[500], textAlign: 'right' },
    scorePoints: { minWidth: 62, fontSize: 13, fontWeight: '700', textAlign: 'right' },
    tagSuccess: { backgroundColor: isDark ? "rgba(22,163,74,0.20)" : '#F0FDF4', borderColor: isDark ? "rgba(34,197,94,0.45)" : '#BBF7D0' },
    tagTextSuccess: { color: isDark ? '#86EFAC' : '#15803D' },
    tagWarning: { backgroundColor: isDark ? "rgba(217,119,6,0.20)" : '#FFFBEB', borderColor: isDark ? "rgba(251,191,36,0.45)" : '#FDE68A' },
    tagTextWarning: { color: isDark ? '#FCD34D' : '#B45309' },
    tagDanger: { backgroundColor: isDark ? "rgba(220,38,38,0.20)" : '#FEF2F2', borderColor: isDark ? "rgba(248,113,113,0.45)" : '#FECACA' },
    tagTextDanger: { color: isDark ? '#FCA5A5' : '#B91C1C' },
    additiveRow: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 12,
        backgroundColor: colors.card,
        padding: 10,
        borderRadius: 10,
        marginTop: 12,
    },
    additiveCode: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        alignSelf: 'flex-start',
    },
    additiveCodeText: {
        fontWeight: '700',
        fontSize: 12,
    },
    additiveName: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.secondary,
    },
    additiveDesc: {
        fontSize: 11,
        color: colors.gray[500],
        marginTop: 2,
        lineHeight: 16,
    },
    infoBox: {
        backgroundColor: colors.card,
        padding: 12,
        borderRadius: 12,
        marginBottom: 12,
        marginTop: 12,
    },
    infoLabel: {
        fontSize: 10,
        color: colors.gray[400],
        fontWeight: '700',
    },
    infoValue: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.secondary,
        marginVertical: 2,
    },
    infoDesc: {
        fontSize: 11,
        color: colors.gray[500],
    },
    divider: {
        height: 1,
        backgroundColor: colors.gray[200],
        marginVertical: 12,
    },
    subTitle: {
        fontSize: 12,
        fontWeight: '800',
        marginBottom: 8,
    },
    bulletRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 6,
        paddingRight: 10,
    },
    bulletText: {
        fontSize: 13,
        color: colors.gray[600],
        flex: 1,
        lineHeight: 18,
    },
});



