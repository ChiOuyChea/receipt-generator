<?php

use App\Models\Product;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Product sales (plan: product list and tap-to-add receipt screen, P4). Additive:
    // - receipt_items.name_key: the line's name as a product name is compared (Product::nameKey),
    //   so past lines of a name can be linked to the product that has it. Filled for every line
    //   already saved; new lines get it as they're saved (ReceiptItem).
    public function up(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->string('name_key', 512)->nullable()->after('name')->index();
        });

        // One update per distinct name: a shop has hundreds of names across thousands of lines.
        DB::table('receipt_items')->select('name')->distinct()->orderBy('name')->pluck('name')
            ->each(fn (string $name) => DB::table('receipt_items')->where('name', $name)->update(['name_key' => Product::nameKey($name)]));
    }

    public function down(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->dropIndex(['name_key']);
            $table->dropColumn('name_key');
        });
    }
};
