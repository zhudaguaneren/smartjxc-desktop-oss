import React from 'react';
import { Card, Typography } from 'antd';
import { motion } from 'framer-motion';

const { Text } = Typography;

interface ModuleCardProps {
  name: string;
  description: string;
  icon: React.ReactNode;
  color: string;
  index: number;
}

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: 'easeOut' as const },
  },
};

const ModuleCard: React.FC<ModuleCardProps> = ({
  name,
  description,
  icon,
  color,
  index: _index,
}) => {
  return (
    <motion.div variants={itemVariants}>
      <Card className="module-card" hoverable>
        <div className="module-card-inner">
          <div
            className="module-icon"
            style={{
              background: `linear-gradient(135deg, ${color}20 0%, ${color}10 100%)`,
              color: color,
            }}
          >
            {icon}
          </div>
          <div className="module-info">
            <Text className="module-name">{name}</Text>
            <Text className="module-desc">{description}</Text>
          </div>
        </div>
        <div
          className="module-accent"
          style={{ background: color }}
        />
      </Card>
    </motion.div>
  );
};

export default ModuleCard;
