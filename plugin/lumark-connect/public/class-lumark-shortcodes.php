<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Shortcodes {
    const PRESETS = 'lumark_connect_presets';

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('lumark_inventory', [$this, 'inventory']);
        add_shortcode('lumark_property', [$this, 'property']);
        add_action('wp_enqueue_scripts', [$this, 'assets']);
    }

    public function assets(): void {
        wp_register_style('lumark-connect', LUMARK_CONNECT_URL . 'assets/lumark-connect.css', [], LUMARK_CONNECT_VERSION);
    }

    public static function build_shortcode(array $atts): string {
        $attributes = [
            'operation' => sanitize_text_field($atts['operation'] ?? ''),
            'tipo' => sanitize_text_field($atts['tipo'] ?? ''),
            'featured' => !empty($atts['featured']) ? 'true' : '',
            'limit' => (int) ($atts['limit'] ?? 24),
            'columns' => (int) ($atts['columns'] ?? 3),
            'filters' => !empty($atts['filters']) ? 'true' : '',
            'order' => sanitize_text_field($atts['order'] ?? 'recientes'),
        ];
        $attributes = array_filter($attributes, fn($v) => $v !== '' && $v !== 0);
        $parts = [];
        foreach ($attributes as $key => $value) $parts[] = $key . '="' . esc_attr($value) . '"';
        return '[lumark_inventory ' . implode(' ', $parts) . ']';
    }

    public function inventory($atts): string {
        wp_enqueue_style('lumark-connect');
        wp_add_inline_style('lumark-connect', Lumark_Connect_Render::styles());
        $atts = shortcode_atts([
            'operation' => '', 'tipo' => '', 'featured' => '', 'limit' => 24,
            'columns' => 3, 'filters' => '', 'order' => 'recientes', 'preset' => '',
        ], $atts, 'lumark_inventory');

        if ($atts['preset'] !== '') {
            $presets = get_option(self::PRESETS, []);
            $key = sanitize_key($atts['preset']);
            if (isset($presets[$key])) $atts = array_merge($atts, (array) $presets[$key]);
        }
        $paged = max(1, (int) (get_query_var('paged') ?: ($_GET['lm_page'] ?? 1)));
        $limit = max(1, min(100, (int) $atts['limit']));
        $operation = sanitize_text_field($_GET['lm_operacion'] ?? $atts['operation']);
        $tipo = sanitize_text_field($_GET['lm_tipo'] ?? $atts['tipo']);
        $client = new Lumark_Connect_Client();
        $result = $client->inventory([
            'limit' => $limit,
            'offset' => ($paged - 1) * $limit,
            'operation' => $operation,
            'tipo' => $tipo,
            'featured' => $atts['featured'],
            'order' => $atts['order'],
        ]);
        if (!$result['ok']) {
            return '<p class="lumark-error">' . esc_html($result['message']) . '</p>';
        }
        $items = (array) ($result['body']['data'] ?? []);
        $pagination = (array) ($result['body']['pagination'] ?? []);
        $html = '<style>' . Lumark_Connect_Render::styles() . '</style>';
        if ($atts['filters'] === 'true') {
            $html .= '<form class="lumark-filters" method="get">';
            $html .= '<label>' . esc_html__('Operación', 'lumark-connect') . '<input name="lm_operacion" value="' . esc_attr($operation) . '"></label>';
            $html .= '<label>' . esc_html__('Tipo', 'lumark-connect') . '<input name="lm_tipo" value="' . esc_attr($tipo) . '"></label>';
            $html .= '<button type="submit">' . esc_html__('Buscar', 'lumark-connect') . '</button></form>';
        }
        $html .= '<div class="lumark-inventory" style="grid-template-columns:repeat(' . max(1, min(6, (int) $atts['columns'])) . ',minmax(0,1fr))">';
        foreach ($items as $property) {
            if (is_array($property)) $html .= Lumark_Connect_Render::card($property, ['columns' => $atts['columns']]);
        }
        $html .= '</div>';
        if (!empty($pagination['hasMore'])) {
            $html .= '<nav class="lumark-pagination"><a href="' . esc_url(add_query_arg('lm_page', $paged + 1)) . '">' . esc_html__('Siguiente', 'lumark-connect') . '</a></nav>';
        }
        return $html;
    }

    public function property($atts): string {
        $atts = shortcode_atts(['id' => ''], $atts, 'lumark_property');
        $id = sanitize_text_field($atts['id']);
        if ($id === '') return '';
        $client = new Lumark_Connect_Client();
        $result = $client->property($id);
        if (!$result['ok']) return '<p class="lumark-error">' . esc_html($result['message']) . '</p>';
        $property = (array) ($result['body']['data'] ?? []);
        if (!$property) return '';
        $html = '<style>' . Lumark_Connect_Render::styles() . '</style><div class="lumark-property">';
        $html .= Lumark_Connect_Render::gallery($property);
        $detail = array_intersect(
            (array) (Lumark_Connect_Permissions::settings()['detail_fields'] ?? []),
            Lumark_Connect_Permissions::visible_fields()
        );
        foreach ($detail as $field) {
            if (!isset($property[$field])) continue;
            $value = $property[$field];
            if (is_array($value)) $value = implode(' · ', array_map('strval', $value));
            $html .= '<p class="lumark-property__' . esc_attr(sanitize_key($field)) . '">' . esc_html((string) $value) . '</p>';
        }
        $phone = (string) (Lumark_Connect_Permissions::settings()['whatsapp'] ?? '');
        if ($phone !== '') {
            $text = rawurlencode(sprintf(__('Me interesa %s', 'lumark-connect'), $property['name'] ?? ''));
            $html .= '<a class="lumark-card__link" href="https://wa.me/' . esc_attr(preg_replace('/\D+/', '', $phone)) . '?text=' . $text . '" rel="noopener">WhatsApp</a>';
        }
        return $html . '</div>';
    }
}
