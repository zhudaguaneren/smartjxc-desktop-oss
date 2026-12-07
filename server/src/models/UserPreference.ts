import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface UserPreferenceAttributes {
  id: number;
  userId: number;
  category: string;
  preferencesJson: string;
  updatedBy?: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type UserPreferenceCreationAttributes = Optional<
  UserPreferenceAttributes,
  'id' | 'updatedBy' | 'createdAt' | 'updatedAt'
>;

const isPreferenceRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

class UserPreference
  extends Model<UserPreferenceAttributes, UserPreferenceCreationAttributes>
  implements UserPreferenceAttributes
{
  public id!: number;
  public userId!: number;
  public category!: string;
  public preferencesJson!: string;
  public updatedBy?: number | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public getParsedPreferences(): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(this.preferencesJson);
      return isPreferenceRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
}

UserPreference.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'user_id',
    },
    category: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    preferencesJson: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '{}',
      field: 'preferences_json',
    },
    updatedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null,
      field: 'updated_by',
    },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
    },
    updatedAt: {
      type: DataTypes.DATE,
      field: 'updated_at',
    },
  },
  {
    sequelize,
    tableName: 'user_preferences',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['user_id', 'category'],
      },
    ],
  },
);

export default UserPreference;
